"""Browser integration with intercepted Supabase responses. See README for test-only env."""
import subprocess
from playwright.sync_api import sync_playwright

owner = "00000000-0000-4000-8000-000000000001"
spaces, versions, errors = [], [], []


def respond(route):
    request = route.request
    path = request.url.split("?")[0].split("/")[-1]
    method = request.method
    if path == 'token':
        payload = dict(access_token='test-session', refresh_token='test-refresh',
                       expires_in=3600, token_type='bearer',
                       user=dict(id=owner, email='test@example.invalid'))
    elif path == 'logout':
        payload = {}
    elif path == 'editup_workspaces':
        if method == 'POST':
            assert request.post_data_json['owner_id'] == owner
            spaces.append(dict(id="ws1", name=request.post_data_json['name']))
            payload = spaces[0]
        else:
            payload = spaces
    elif path == 'editup_project_versions':
        if method == 'POST':
            body = request.post_data_json
            assert body['owner_id'] == owner and body['workspace_id'] == 'ws1'
            assert 'blob:' not in request.post_data
            versions.append(dict(id='version1', created_at='2026-01-01T00:00:00Z', **body))
            payload = dict(id='version1')
        elif method == 'DELETE':
            payload = versions.pop()
        elif 'select=snapshot' in request.url:
            payload = versions[0]
        else:
            payload = versions
    else:
        errors.append(path)
        route.abort()
        return
    route.fulfill(json=payload, headers={'Access-Control-Allow-Origin':'*'})


def check_dropbox(page, click):
    video = subprocess.check_output([
        'ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:duration=1',
        '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'
    ])
    actions = []

    def dropbox(route):
        body = route.request.post_data_json
        assert body['space'] == spaces[0]['id']
        assert route.request.headers['authorization'] == 'Bearer test-session'
        action = body['action']
        actions.append(action)
        if action == 'status':
            route.fulfill(json={'connected': 'start' in actions})
        elif action == 'start':
            assert body['path'] == '/Clientes/Estúdio'
            route.fulfill(json={'url': 'https://www.dropbox.com/oauth2/authorize?test'})
        elif action == 'list':
            if 'item' not in body:
                entries = [dict(id='id:dir', name='Brutos', folder=True)]
                cursor = None
            else:
                assert body['item'] == 'id:dir'
                if 'cursor' not in body:
                    entries, cursor = [], 'next'
                else:
                    assert body['cursor'] == 'next'
                    entries = [dict(id='id:take', name='Take.mp4', rev='abc', size=len(video))]
                    cursor = None
            route.fulfill(json=dict(root='Estúdio', entries=entries, cursor=cursor))
        elif action == 'download':
            assert body['item'] == 'id:take' and body['rev'] == 'abc'
            route.fulfill(body=video, content_type='video/mp4')
        elif action == 'disconnect':
            route.fulfill(json=dict(disconnected=True, revoked=True))
        else:
            route.abort()
            errors.append(action)

    page.route('**/api/dropbox', dropbox)
    click('＋ Novo')
    click('Dropbox')
    page.get_by_label('Pasta no Dropbox').fill('/Clientes/Estúdio')
    click('Conectar Dropbox')
    link = page.get_by_role('link', name='Abrir Dropbox', exact=False)
    assert link.get_attribute('target') == '_blank'
    click('Verificar conexão')
    page.get_by_text('Brutos', exact=True).click()
    click('Carregar mais')
    page.get_by_text('Take.mp4', exact=True).click()
    page.locator('.asset').click()
    page.wait_for_function("document.querySelector('.stage video')?.videoWidth === 320")
    assert page.locator('.clip').count() == 1
    click('Dropbox')
    click('Desconectar')
    page.get_by_label('Pasta no Dropbox').wait_for()
    assert actions[-1] == 'disconnect'
    assert page.locator('.clip').count() == 1


def check_blob(page, click, cloud):
    """Use real SDK multipart requests with mock storage and a local test MP4."""
    import hashlib
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    import shutil
    from threading import Thread
    import os
    import tempfile
    from pathlib import Path

    with tempfile.TemporaryDirectory() as tmp:
        video = Path(tmp) / 'large.mp4'
        target = int(os.environ.get('EDITUP_TEST_MB', '18')) * 1048576
        subprocess.run([
            'ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=16',
            '-vf', 'noise=alls=30:allf=t+u', '-fs', str(target), '-c:v', 'libx264', '-threads', '3',
            '-preset', 'ultrafast', '-crf', '7', '-movflags', '+faststart', str(video)
        ], check=True)
        size = video.stat().st_size
        assert size >= target
        with video.open('rb') as source:
            digest = hashlib.file_digest(source, 'sha256').hexdigest()
        parts, stages = {}, []
        pathname = 'editup/test/' + digest + '.mp4'
        store = 'https://test.private.blob.vercel-storage.com/' + pathname

        # Serve the mock download as a stream instead of serializing hundreds
        # of MB through Playwright's protocol for route.fulfill(path=...).
        class Download(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path != '/'+pathname:
                    self.send_error(404)
                    return
                self.send_response(200)
                self.send_header('Content-Length', str(size))
                self.send_header('Content-Type', 'video/mp4')
                self.send_header('Access-Control-Allow-Origin','http://localhost:3100')
                self.end_headers()
                with video.open('rb') as source:
                    shutil.copyfileobj(source, self.wfile)

        server = ThreadingHTTPServer(('127.0.0.1', 0), Download)
        Thread(target=server.serve_forever, daemon=True).start()

        def media(route):
            body = route.request.post_data_json
            assert body['size'] == size and body['digest'] == digest
            assert body['space'] == spaces[0]['id']
            assert len(route.request.post_data) < 512
            stages.append(body['action'])
            if body['action'] == 'prepare':
                route.fulfill(json=dict(pathname=pathname, uploadToken='vercel_blob_client_test_mock'))
            elif body['action'] == 'verify':
                assert sum(parts.values()) == size
                route.fulfill(json={'ready': True})
            else:
                assert body['action'] == 'read'
                route.fulfill(json={'url': f'http://127.0.0.1:{server.server_port}/{pathname}'})

        def mpu(route):
            headers = route.request.headers
            assert headers.get('x-vercel-blob-access') == 'private'
            action = headers['x-mpu-action']
            if action == 'create':
                payload = dict(key=pathname, uploadId='test')
            elif action == 'upload':
                index = int(headers['x-mpu-part-number'])
                parts[index] = int(headers['x-content-length'])
                payload = dict(etag='part' + str(index))
            else:
                assert action == 'complete' and len(parts) > 1
                assert len(route.request.post_data_json) == len(parts)
                payload = dict(pathname=pathname, url=store, contentType='video/mp4')
            route.fulfill(json=payload, headers={'Access-Control-Allow-Origin': '*'})

        page.route('**/api/media', media)
        page.route('https://vercel.com/api/blob/**', mpu)
        page.set_default_timeout(60000)
        click('＋ Novo')
        page.locator('input[type=file]').first.set_input_files(video)
        page.locator('.asset').click()
        cloud()
        page.get_by_label('Nome do projeto').fill('Projeto grande')
        page.get_by_label('Incluir mídias').check()
        click('Salvar na nuvem')
        page.locator('.project strong', has_text='Projeto grande').wait_for()
        assert stages == ['prepare', 'verify']
        assert versions[0]['snapshot']['assets'][0]['blobType'] == 'video/mp4'
        assert 'uploadToken' not in str(versions)
        click('＋ Novo')
        cloud()
        click('Abrir')
        page.wait_for_function("document.querySelector('.stage video')?.videoWidth === 1280")
        server.shutdown()
        server.server_close()
        assert stages[-1] == 'read'
        assert page.locator('.clip').count() == 1
        print(f'MP4: {size} bytes in {len(parts)} parts, verified after restore')


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium')
    page = browser.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.route('https://editup-test.invalid/**', respond)
    page.goto('http://localhost:3100', wait_until='networkidle')

    def click(label):
        page.get_by_role('button', name=label, exact=True).click()

    def cloud():
        click('Projetos')
        click('Nuvem')

    original = dict(name='original.svg', mimeType='image/svg+xml',
                    buffer=b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')
    page.locator('input[type=file]').first.set_input_files(original)
    page.locator('.asset').first.click()
    cloud()
    page.get_by_label('E-mail').fill('test@example.invalid')
    page.get_by_label('Senha').fill('mock-only')
    click('Entrar')
    page.get_by_label('Nome do espaço').fill('Estúdio')
    click('Criar espaço')
    page.get_by_label('Nome do projeto').fill('Versão remota')
    click('Salvar na nuvem')
    page.locator('.project strong', has_text='Versão remota').wait_for()
    click('＋ Novo')
    cloud()
    click('Abrir')
    files = page.get_by_label('Arquivos originais')
    files.set_input_files({**original, 'buffer': b'wrong'})
    page.get_by_text('Arquivos ausentes ou diferentes', exact=False).wait_for()
    files.set_input_files(original)
    page.locator('.clip').wait_for()
    assert page.locator('.stage img').evaluate('(img) => img.naturalWidth') == 10
    cloud()
    click('Excluir')
    page.get_by_text('Nenhuma versão neste espaço.').wait_for()
    click('Fechar')
    check_dropbox(page, click)
    check_blob(page, click, cloud)
    cloud()
    click('Sair')
    page.get_by_label('E-mail').wait_for()
    assert not errors, errors
    browser.close()
