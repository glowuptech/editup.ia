"""Run with Python Playwright, Chromium, FFmpeg and the Next server on port 3000."""
import subprocess
from tempfile import TemporaryDirectory
from pathlib import Path
from playwright.sync_api import sync_playwright

with TemporaryDirectory() as tmp, sync_playwright() as pw:
    source = Path(tmp) / "sample.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                    "testsrc2=size=320x240:duration=2", "-c:v", "libx264", str(source)], check=True)
    browser = pw.chromium.launch(executable_path="/usr/bin/chromium")
    page = browser.new_page()
    page.set_default_timeout(10000)
    page.on("dialog", lambda d: d.accept())
    page.on("pageerror", lambda e: print(e))
    page.goto("http://localhost:3000", wait_until="networkidle")
    def click(label):
        page.get_by_role("button", name=label, exact=True).click()
    click("＋ Novo")
    page.locator('input[type=file]').first.set_input_files(source)
    page.locator(".asset").first.click()
    click("Projetos locais")
    page.get_by_label("Nome do projeto").fill("Teste local")
    click("Salvar versão")
    page.get_by_text("Teste local", exact=True).wait_for()
    page.reload(wait_until="networkidle")
    click("Projetos locais")
    click("Abrir")
    page.locator(".asset").first.wait_for()
    click("↗ Exportar")
    with page.expect_download(timeout=30000) as download:
        click("Exportar MP4 (cortes)")
    duration = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
        "format=duration", "-of", "csv=p=0", download.value.path()])
    assert abs(float(duration)-2) < 0.1
    click("Projetos locais")
    click("Excluir")
    page.get_by_text("Nenhuma versão salva.").wait_for()
    browser.close()
