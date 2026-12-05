'use strict';

/**
 * Lógica dependente de plataforma, sem dependência do Electron (testável em Node puro).
 * Tudo aqui recebe o ambiente por parâmetro em vez de ler `process`/`app` diretamente.
 */

const nodePath = require('path');

/** Deve ser idêntico a build.appId no package.json (verificado nos testes). */
const APP_ID = 'io.github.igorgmnzmonte.glyphgrab';

/**
 * AppUserModelID do Windows. Precisa casar com o atalho do Menu Iniciar criado pelo
 * instalador NSIS (que usa build.appId); senão as notificações aparecem como "Electron"
 * ou nem aparecem. Em modo dev não há atalho registrado: a recomendação do Electron é
 * usar o caminho do executável.
 */
function appUserModelId({ isPackaged, execPath }) {
  return isPackaged ? APP_ID : execPath;
}

/**
 * Tamanho da captura em pixels físicos. No Windows, display.bounds está em DIPs e cada
 * monitor pode ter seu próprio scaleFactor (1, 1.25, 1.5, 1.75, 2...).
 */
function physicalSize(display) {
  const sf = Number(display.scaleFactor) || 1;
  return {
    width: Math.round(display.bounds.width * sf),
    height: Math.round(display.bounds.height * sf),
  };
}

/**
 * Escolhe, entre as fontes de `desktopCapturer.getSources({types:['screen']})`, a que
 * corresponde ao `display`. Cada fonte deve ter `display_id` e `size` ({width,height}).
 *
 * Ordem de confiança:
 *  1. display_id === String(display.id)  (Windows, macOS, X11 — o caso normal)
 *  2. fonte única
 *  3. proporção (largura/altura) única entre as fontes — Linux/Wayland vem sem display_id
 *  4. mesma posição na lista de screen.getAllDisplays()
 *  5. primeira fonte
 * @returns {{ source: object, method: string } | null}
 */
function pickScreenSource(sources, display, allDisplays = []) {
  if (!Array.isArray(sources) || sources.length === 0) return null;

  const id = String(display.id);
  const byId = sources.find((s) => s.display_id !== undefined && s.display_id !== '' && String(s.display_id) === id);
  if (byId) return { source: byId, method: 'display_id' };

  if (sources.length === 1) return { source: sources[0], method: 'single' };

  const target = display.bounds.width / display.bounds.height;
  const sameAspect = sources.filter((s) => {
    const sz = s.size;
    return sz && sz.width > 0 && sz.height > 0 && Math.abs(sz.width / sz.height - target) < 0.01;
  });
  if (sameAspect.length === 1) return { source: sameAspect[0], method: 'aspect' };

  const index = allDisplays.findIndex((d) => String(d.id) === id);
  if (index >= 0 && sources[index]) return { source: sources[index], method: 'index' };

  return { source: sources[0], method: 'first' };
}

/** Retângulos iguais (tolerância de 1 px para arredondamento de DPI). */
function sameBounds(a, b, tolerance = 1) {
  return ['x', 'y', 'width', 'height'].every((k) => Math.abs(Number(a[k]) - Number(b[k])) <= tolerance);
}

/**
 * Como o "Iniciar com o Sistema" funciona em cada plataforma.
 *  - Linux: arquivo XDG ~/.config/autostart (também em dev: aponta para electron + projeto).
 *  - Windows/macOS: app.setLoginItemSettings. Desativado em dev, para não registrar o
 *    electron.exe genérico. No .exe portátil, process.execPath é uma pasta temporária
 *    apagada ao sair: o caminho real vem em PORTABLE_EXECUTABLE_FILE.
 */
function autostartSupport({ platform, isPackaged, execPath, env = {} }) {
  if (platform === 'linux') return { available: true, mechanism: 'xdg' };
  if (platform === 'win32' || platform === 'darwin') {
    if (!isPackaged) {
      return { available: false, mechanism: 'login-item', reason: 'packaged-only' };
    }
    const portable = platform === 'win32' && Boolean(env.PORTABLE_EXECUTABLE_FILE);
    return { available: true, mechanism: 'login-item', path: portable ? env.PORTABLE_EXECUTABLE_FILE : execPath, portable };
  }
  return { available: false, mechanism: 'none', reason: 'unsupported' };
}

/**
 * Onde procurar os modelos do Tesseract, em ordem: recursos do pacote
 * (extraResources -> resources/tessdata) e, em dev, a pasta do projeto.
 * `pathImpl` permite testar separadores do Windows (path.win32) em qualquer SO.
 */
function tessdataCandidates({ resourcesPath, appDir, pathImpl = nodePath }) {
  return [resourcesPath ? pathImpl.join(resourcesPath, 'tessdata') : null, pathImpl.join(appDir, 'tessdata')].filter(
    Boolean,
  );
}

/**
 * Representações do ícone da bandeja por plataforma: [px, scaleFactor].
 * Windows: 16 px a 100% e uma representação para cada escala fracionada comum,
 * para o Windows 11 não reamostrar (e borrar) o ícone em 125%/150%/175%.
 */
function trayIconSizes(platform) {
  if (platform === 'win32') return [[16, 1], [20, 1.25], [24, 1.5], [28, 1.75], [32, 2], [48, 3]];
  return [[32, 1], [64, 2]];
}

/**
 * Variáveis de ambiente para o Chromium ignorar a escala de texto do GNOME (text-scaling-factor).
 *
 * No Wayland o Chromium multiplica essa escala no devicePixelRatio, mas dimensiona a janela sem
 * ela: com 1.15 a página fica 15% maior que a janela e o compositor mostra só o canto superior
 * esquerdo (o overlay aparece com zoom e a borda direita/inferior não pode ser selecionada).
 * O GSettings em memória devolve os padrões (escala 1); a escala real do monitor continua valendo.
 * O único conteúdo desenhado pelo Chromium no GlyphGrab é o overlay, que precisa ser 1:1 com a tela.
 * Um GSETTINGS_BACKEND definido pelo usuário é respeitado.
 */
function textScaleEnv({ isWayland, env }) {
  if (!isWayland || (env && env.GSETTINGS_BACKEND)) return null;
  return { GSETTINGS_BACKEND: 'memory' };
}

module.exports = {
  APP_ID,
  textScaleEnv,
  appUserModelId,
  physicalSize,
  pickScreenSource,
  sameBounds,
  autostartSupport,
  tessdataCandidates,
  trayIconSizes,
};
