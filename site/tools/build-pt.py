#!/usr/bin/env python3
"""Builds site/pt/index.html from site/index.html.

Every replacement must match at least once, so a change to the English page that drops a string
stops the build instead of leaving English on the Portuguese page. Run from anywhere:
    python3 site/tools/build-pt.py
"""
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
src = (SITE / 'index.html').read_text(encoding='utf-8')

# (english, portuguese[, expected count]); count None = one or more
T = [
    # head
    ('<html lang="en"', '<html lang="pt-BR"'),
    ('<title>GlyphGrab: screen OCR for remote desktops and VMs</title>',
     '<title>GlyphGrab: OCR de tela para áreas de trabalho remotas e VMs</title>'),
    ('content="A free tray app for Windows and Linux: press Ctrl+Shift+X, drag over any text on screen and it lands on your clipboard, read offline."',
     'content="Um app de bandeja gratuito para Windows e Linux: pressione Ctrl+Shift+X, arraste sobre qualquer texto da tela e ele vai para a área de transferência, lido offline."'),
    ('<meta property="og:title" content="GlyphGrab: screen OCR for remote desktops and VMs">',
     '<meta property="og:title" content="GlyphGrab: OCR de tela para áreas de trabalho remotas e VMs">\n<meta property="og:locale" content="pt_BR">'),
    ('content="Press Ctrl+Shift+X, drag over text in a Guacamole tab, a VM or a terminal, and paste it. Offline, MIT-licensed."',
     'content="Pressione Ctrl+Shift+X, arraste sobre um texto numa aba do Guacamole, numa VM ou num terminal e cole. Offline, licença MIT."'),
    ('<link rel="canonical" href="https://igorgmnzmonte.github.io/glyphgrab/">',
     '<link rel="canonical" href="https://igorgmnzmonte.github.io/glyphgrab/pt/">'),

    # nav
    ('>Skip to content<', '>Pular para o conteúdo<'),
    ('aria-label="Main"', 'aria-label="Principal"'),
    ('href="#features">Features</a>', 'href="#features">Recursos</a>', None),
    ('href="#faq">Questions</a>', 'href="#faq">Perguntas</a>', None),
    ('<p class="t-label">Windows 10 and 11</p>', '<p class="t-label">Windows 10 e 11</p>'),
    ('Installer<span>Per user, no admin rights</span>', 'Instalador<span>Por usuário, sem direitos de administrador</span>'),
    ('Portable<span>One .exe, no installation</span>', 'Portátil<span>Um .exe, sem instalação</span>'),
    ('AppImage<span>Any distribution, x86_64</span>', 'AppImage<span>Qualquer distribuição, x86_64</span>'),
    ('Pacman package<span>Arch, CachyOS, Manjaro</span>', 'Pacote pacman<span>Arch, CachyOS, Manjaro</span>'),
    ('<p class="t-label">Project</p>', '<p class="t-label">Projeto</p>'),
    ('Source code<span>MIT license, on GitHub</span>', 'Código-fonte<span>Licença MIT, no GitHub</span>'),
    ('All releases<span>Notes and SHA256 sums</span>', 'Todas as versões<span>Notas e somas SHA256</span>'),
    ('<a class="nav__link" href="pt/" hreflang="pt-BR" lang="pt-BR">Português</a>',
     '<a class="nav__link" href="../" hreflang="en" lang="en">English</a>'),
    ('Download GlyphGrab', 'Baixar o GlyphGrab', None),

    # hero
    ('Version 1.0.0 for Windows and Linux', 'Versão 1.0.0 para Windows e Linux'),
    ('<h1 id="hero-h">Screen OCR for remote desktops and VMs</h1>',
     '<h1 id="hero-h">OCR de tela para áreas de trabalho remotas e VMs</h1>'),
    ('<p class="hero__lead">Press <kbd>Ctrl+Shift+X</kbd>, drag over text in a Guacamole tab, a VM console or a terminal, and paste it anywhere. The OCR runs on your machine.</p>',
     '<p class="hero__lead">Pressione <kbd>Ctrl+Shift+X</kbd>, arraste sobre um texto numa aba do Guacamole, num console de VM ou num terminal e cole onde quiser. O OCR roda na sua máquina.</p>'),
    ('>Read the source</a>', '>Ver o código-fonte</a>'),
    ('aria-label="A remote console with the GlyphGrab selection over an error line, and the notification that the text was copied"',
     'aria-label="Um console remoto com a seleção do GlyphGrab sobre uma linha de erro e a notificação de que o texto foi copiado"'),
    ('Remote desktop · db02', 'Área de trabalho remota · db02', 2),
    ('Text copied!', 'Texto copiado!', None),

    # demo
    ('<h2 id="demo-h">The GlyphGrab overlay on a remote console</h2>',
     '<h2 id="demo-h">O overlay do GlyphGrab num console remoto</h2>'),
    ('<p>This console is a picture, so <kbd>Ctrl+C</kbd> gets nothing from it. Drag a box over any lines and the text inside goes to your clipboard. <kbd>Esc</kbd> or a right-click cancels.</p>',
     '<p>Este console é uma imagem, então o <kbd>Ctrl+C</kbd> não pega nada dele. Arraste uma caixa sobre as linhas e o texto dentro dela vai para a área de transferência. <kbd>Esc</kbd> ou o botão direito cancela.</p>'),
    ('>Play the capture</button>', '>Ver a captura</button>'),
    ('data-gg-demo role="application" aria-label="A remote session showing a terminal; drag a box over lines to copy their text"',
     'data-gg-demo data-copied="Texto copiado!" data-blocked="Texto lido; o navegador bloqueou a área de transferência" data-empty="Nenhum texto identificado na área selecionada." role="application" aria-label="Uma sessão remota com um terminal; arraste uma caixa sobre as linhas para copiar o texto"'),
    ('<span class="gg-win__meta">Clipboard sync off</span>', '<span class="gg-win__meta">Área de transferência isolada</span>'),
    ('Drag to select text · <kbd>Esc</kbd> or right-click to cancel',
     'Arraste para selecionar o texto · <kbd>Esc</kbd> ou botão direito para cancelar'),

    # features
    ('What GlyphGrab does after you let go. <span class="muted">Read, copy, show, step aside.</span>',
     'O que o GlyphGrab faz quando você solta. <span class="muted">Lê, copia, mostra e sai da frente.</span>'),
    ('<h3>Reads English and Portuguese offline</h3>', '<h3>Lê inglês e português offline</h3>'),
    ('<p>The Tesseract models ship inside the package. Dark terminal themes are inverted before reading.</p>',
     '<p>Os modelos do Tesseract vêm no pacote. Temas escuros são invertidos antes da leitura.</p>'),
    ('<h3>Captures the screen under the cursor</h3>', '<h3>Captura a tela sob o cursor</h3>'),
    ("<p>At that monitor's real resolution and scaling, even when it sits left of the main display.</p>",
     '<p>Na resolução e na escala reais desse monitor, mesmo à esquerda do principal.</p>'),
    ('<div class="gg-displays__head">Displays</div>', '<div class="gg-displays__head">Monitores</div>'),
    ('<span>Captured</span><b>Display 2 · 1920 x 1080 px</b>', '<span>Capturado</span><b>Monitor 2 · 1920 x 1080 px</b>'),
    ('<h3>Waits in the tray with no window</h3>', '<h3>Espera na bandeja, sem janela</h3>'),
    ('<p>Nothing in Alt+Tab. The menu keeps your last text and the launch-at-startup switch.</p>',
     '<p>Nada no Alt+Tab. O menu guarda o último texto e a opção de iniciar com o sistema.</p>'),
    ('>Capture Text (Ctrl+Shift+X)<', '>Capturar Texto (Ctrl+Shift+X)<'),
    ('>Copy Last Text: "ERROR 403: access denied"<', '>Copiar Último Texto: "ERROR 403: access denied"<'),
    ('>Launch at Startup<', '>Iniciar com o Sistema<'),
    ('<div class="gg-menu__item">Quit</div>', '<div class="gg-menu__item">Sair</div>'),
    ('<h3>Shows the copied text in a notification</h3>', '<h3>Mostra o texto copiado numa notificação</h3>'),
    ('<p>A notification shows how the text starts, so a bad read is caught before you paste it.</p>',
     '<p>A notificação mostra o começo do texto, então uma leitura errada aparece antes de você colar.</p>'),
    ('<time>now</time>', '<time>agora</time>'),

    # privacy statement
    ('>Nothing leaves your machine</h2>', '>Nada sai da sua máquina</h2>'),
    ("<p class=\"mo-la__sub\">The screenshot is read on your computer with OCR models that are part of the install, so a capture of a customer's server is never uploaded.</p>",
     '<p class="mo-la__sub">A captura é lida no seu computador, com modelos de OCR que vêm na instalação: a tela do servidor de um cliente nunca é enviada.</p>'),
    ('<li><b>Engine</b><span>Tesseract, running inside GlyphGrab</span></li>', '<li><b>Motor</b><span>Tesseract, rodando dentro do GlyphGrab</span></li>'),
    ('<li><b>Models</b><span>English and Portuguese, in the package</span></li>', '<li><b>Modelos</b><span>Inglês e português, no pacote</span></li>'),
    ('<li><b>Account</b><span>None. No sign-in, no telemetry</span></li>', '<li><b>Conta</b><span>Nenhuma. Sem login, sem telemetria</span></li>'),

    # download
    ('Downloads for Windows and Linux. <span class="muted">Version <span data-version>1.0.0</span>, x64.</span>',
     'Downloads para Windows e Linux. <span class="muted">Versão <span data-version>1.0.0</span>, x64.</span>'),
    ('aria-label="Platform"', 'aria-label="Plataforma"'),
    ('>Shortcut</button>', '>Atalho</button>'),
    ('<p>The installer sets GlyphGrab up for your user, without administrator rights. The portable <code>.exe</code> runs from any folder or USB drive.</p>',
     '<p>O instalador configura o GlyphGrab para o seu usuário, sem direitos de administrador. O <code>.exe</code> portátil roda de qualquer pasta ou pendrive.</p>'),
    ('>Download the installer</a>', '>Baixar o instalador</a>'),
    ('>Download the portable .exe</a>', '>Baixar o .exe portátil</a>'),
    ('<p>The AppImage runs on any x86_64 distribution. On Arch and CachyOS the <code>.pacman</code> package installs <code>/usr/bin/glyphgrab</code> and pulls in <code>wl-clipboard</code>.</p>',
     '<p>O AppImage roda em qualquer distribuição x86_64. No Arch e no CachyOS o pacote <code>.pacman</code> instala <code>/usr/bin/glyphgrab</code> e traz o <code>wl-clipboard</code>.</p>'),
    ('>Download the AppImage</a>', '>Baixar o AppImage</a>'),
    ('>Download the .pacman</a>', '>Baixar o .pacman</a>'),
    ('<p>Windows, KDE and GNOME take <kbd>Ctrl+Shift+X</kbd> on their own. Hyprland never delivers it to apps, so GlyphGrab shows the one line to add to your config.</p>',
     '<p>Windows, KDE e GNOME aceitam o <kbd>Ctrl+Shift+X</kbd> sozinhos. O Hyprland nunca entrega o atalho aos apps, então o GlyphGrab mostra a linha que vai na sua config.</p>'),
    ('<a class="link" href="https://github.com/igorgmnzmonte/glyphgrab#shortcut-on-wayland">Read the Wayland notes</a>',
     '<a class="link" href="https://github.com/igorgmnzmonte/glyphgrab/blob/main/README.pt-BR.md#atalho-no-wayland">Ler as notas sobre Wayland</a>'),
    ('Release assets · v', 'Arquivos da versão · v'),
    ('<small>Installer · 140 MB</small>', '<small>Instalador · 140 MB</small>'),
    ('<small>Portable · 121 MB</small>', '<small>Portátil · 121 MB</small>'),
    ('<small>Checksums for every file</small>', '<small>Somas de verificação de cada arquivo</small>'),
    ('<b>Windows protected your PC</b><span>More info → Run anyway</span>',
     '<b>O Windows protegeu o computador</b><span>Mais informações → Executar assim mesmo</span>'),
    ('resolving dependencies... installing glyphgrab', 'resolvendo dependências... instalando glyphgrab'),
    ('# or, on any distribution:', '# ou, em qualquer distribuição:'),
    ('# GlyphGrab starts in the tray; Ctrl+Shift+X captures', '# o GlyphGrab abre na bandeja; Ctrl+Shift+X captura'),
    ('-- Hyprland 0.55+, Lua config', '-- Hyprland 0.55+, config em Lua'),
    ('# hyprland.conf, classic syntax', '# hyprland.conf, sintaxe clássica'),
    ('# KDE, GNOME: a custom shortcut to the same command', '# KDE, GNOME: um atalho personalizado para o mesmo comando'),

    # faq
    ('<h2 id="faq-h">Questions</h2>', '<h2 id="faq-h">Perguntas</h2>'),
    ('<p>Bugs and requests go to GitHub: <a class="link" href="https://github.com/igorgmnzmonte/glyphgrab/issues">open an issue</a>.</p>',
     '<p>Bugs e pedidos vão para o GitHub: <a class="link" href="https://github.com/igorgmnzmonte/glyphgrab/issues">abra uma issue</a>.</p>'),
    ('aria-label="Runs on Windows 10 and 11, Ubuntu, Arch Linux, KDE Plasma and GNOME"',
     'aria-label="Roda no Windows 10 e 11, Ubuntu, Arch Linux, KDE Plasma e GNOME"'),
    ('alt="">Any x86_64 Linux</span>', 'alt="">Qualquer Linux x86_64</span>'),
    ('<h3>Does GlyphGrab upload screenshots?</h3><p>No. The OCR models ship in the package and the capture is read on your computer, so it works offline.</p>',
     '<h3>O GlyphGrab envia capturas para a internet?</h3><p>Não. Os modelos de OCR vêm no pacote e a captura é lida no seu computador, então funciona offline.</p>'),
    ('<h3>Why does Windows warn on first launch?</h3><p>It is not code-signed. Click More info, then Run anyway.</p>',
     '<h3>Por que o Windows avisa na primeira execução?</h3><p>Ele não tem assinatura de código. Clique em Mais informações e em Executar assim mesmo.</p>'),
    ('<h3>Does the shortcut work on Linux Wayland?</h3><p>On KDE and GNOME, yes. Hyprland ignores app shortcuts, so you add one bind line.</p>',
     '<h3>O atalho funciona no Linux com Wayland?</h3><p>No KDE e no GNOME, sim. O Hyprland ignora atalhos de apps; basta uma linha de bind.</p>'),
    ('<h3>How much memory does GlyphGrab use?</h3><p>About 270 MB idle. OCR adds 90 to 190 MB, freed after 2 minutes idle.</p>',
     '<h3>Quanta memória o GlyphGrab usa?</h3><p>Uns 270 MB parado. O OCR soma 90 a 190 MB e é liberado após 2 min sem uso.</p>'),
    ('<h3>Can GlyphGrab read an image file?</h3><p>Yes. <code>glyphgrab --ocr-file=shot.png</code> prints the text and exits, with no window.</p>',
     '<h3>O GlyphGrab lê um arquivo de imagem?</h3><p>Sim. <code>glyphgrab --ocr-file=shot.png</code> imprime o texto e sai, sem abrir janela.</p>'),
    ('<h3>Which languages does the OCR read?</h3><p>English and Portuguese, accents included. Other languages are not bundled yet.</p>',
     '<h3>Quais idiomas o OCR lê?</h3><p>Inglês e português, com acentos. Outros idiomas ainda não vêm no pacote.</p>'),

    # close and footer
    ('<h2 id="close-h">Grab the text from your next remote session</h2>', '<h2 id="close-h">Pegue o texto da sua próxima sessão remota</h2>'),
    ('<p>Free and MIT-licensed. Version <span data-version>1.0.0</span> for Windows 10, Windows 11 and Linux.</p>',
     '<p>Gratuito e com licença MIT. Versão <span data-version>1.0.0</span> para Windows 10, Windows 11 e Linux.</p>'),
    ('<p class="footer__lede">A tray app that turns any text on your screen into text on your clipboard.</p>',
     '<p class="footer__lede">Um app de bandeja que transforma qualquer texto da tela em texto na área de transferência.</p>'),
    ('<h3>Product</h3>', '<h3>Produto</h3>'),
    ('<h3>Project</h3>', '<h3>Projeto</h3>'),
    ('>Source code</a>', '>Código-fonte</a>'),
    ('/releases">Releases</a>', '/releases">Versões</a>'),
    ('<h3>Docs</h3>', '<h3>Documentação</h3>'),
    ('<a href="https://github.com/igorgmnzmonte/glyphgrab#readme">README</a>',
     '<a href="https://github.com/igorgmnzmonte/glyphgrab/blob/main/README.pt-BR.md">README</a>'),
    ('>MIT license</a>', '>Licença MIT</a>'),
    ('<h3>Language</h3>', '<h3>Idioma</h3>'),
    ('<li><a href="./" aria-current="page">English</a></li><li><a href="pt/" hreflang="pt-BR" lang="pt-BR">Português</a></li>',
     '<li><a href="../" hreflang="en" lang="en">English</a></li><li><a href="./" aria-current="page">Português</a></li>'),
    ('Product names and logos are trademarks of their owners', 'Nomes e logotipos de produtos são marcas de seus donos'),
    ('<span>Built by <a href="https://github.com/igorgmnzmonte">', '<span>Desenvolvido por <a href="https://github.com/igorgmnzmonte">'),
]

out = src
missing = []
for item in T:
    en, pt = item[0], item[1]
    want = item[2] if len(item) > 2 else 1
    n = out.count(en)
    if n == 0 or (want is not None and n != want):
        missing.append(f'{n}x (want {want}): {en[:90]}')
        continue
    out = out.replace(en, pt)

# paths: the page sits one folder down
out = re.sub(r'(href|src)="(assets/|favicon\.svg|site\.css|site\.js)', r'\1="../\2', out)
out = out.replace('src=\\"favicon.svg\\"', 'src=\\"../favicon.svg\\"')

if missing:
    sys.exit('build-pt: not found in index.html:\n  ' + '\n  '.join(missing))

# anything still English that a reader would see is a missed string: a short guard list
for word in ('Download the', 'Read the', 'Questions', 'Features', 'Version ', 'Skip to content'):
    if word in re.sub(r'<!--.*?-->', '', out, flags=re.S):
        sys.exit(f'build-pt: English left on the page: {word!r}')

(SITE / 'pt').mkdir(exist_ok=True)
(SITE / 'pt' / 'index.html').write_text(out, encoding='utf-8')
print('build-pt: wrote', SITE / 'pt' / 'index.html')
