"""Browser integration with intercepted Supabase responses. See README for test-only env."""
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
    click('Sair')
    page.get_by_label('E-mail').wait_for()
    assert not errors, errors
    browser.close()
