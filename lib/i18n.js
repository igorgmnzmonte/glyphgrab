'use strict';

/**
 * Textos visíveis ao usuário (menu da bandeja, notificações, overlay) em inglês e português.
 * Inglês é o padrão; português é usado quando o sistema prefere qualquer variante de "pt".
 * Logs de depuração não passam por aqui.
 */

const MESSAGES = {
  en: {
    'tray.capture': 'Capture Text ({shortcut})',
    'tray.copyLast': 'Copy Last Text: "{text}"',
    'tray.copyLastEmpty': 'Copy Last Text (empty)',
    'tray.autostart': 'Launch at Startup',
    'tray.autostartUnavailable': 'Launch at Startup ({reason})',
    'tray.quit': 'Quit',
    'tray.recognizing': 'recognizing text…',

    'autostart.reason.packaged-only': 'installed app only',
    'autostart.reason.unsupported': 'unsupported platform',

    'notify.copied': 'Text copied!',
    'notify.copyFailed': 'Copy failed: {error}',
    'notify.autostartFailed': 'Could not change launch at startup: {error}',
    'notify.noText': 'No text found in the selected area.',
    'notify.errorDetail': 'Error: {error}',
    'notify.captureFailed': 'Screen capture failed',
    'notify.overlayTimeout': 'The selection window did not load in time.',
    'notify.inTray': '{app} is in the tray',
    'notify.shortcutFailed':
      'The {shortcut} shortcut could not be registered. Use the tray menu or create a system shortcut for the command "glyphgrab --capture".',
    'notify.alreadyRunning': 'Already running in the tray. Use {shortcut} or "glyphgrab --capture".',
    'notify.hyprlandTitle': 'Set up the {shortcut} shortcut in Hyprland',
    'notify.hyprlandBody': 'Add to {file}:\n{line}',

    'error.grimMissing': 'grim is not installed',
    'error.grimInvalid': 'grim returned invalid data',
    'error.hyprlandMonitor': 'could not identify the Hyprland monitor',
    'error.spectacleMissing': 'spectacle is not installed',
    'error.spectacleInvalid': 'spectacle returned invalid data',
    'error.noScreens': 'no screens available to capture',
    'error.emptyCapture': 'empty capture (permission denied?)',
    'error.clipboard': 'could not write to the clipboard',

    'overlay.select': 'Drag to select text',
    'overlay.cancel': 'or right-click to cancel',
  },
  pt: {
    'tray.capture': 'Capturar Texto ({shortcut})',
    'tray.copyLast': 'Copiar Último Texto: "{text}"',
    'tray.copyLastEmpty': 'Copiar Último Texto (vazio)',
    'tray.autostart': 'Iniciar com o Sistema',
    'tray.autostartUnavailable': 'Iniciar com o Sistema ({reason})',
    'tray.quit': 'Sair',
    'tray.recognizing': 'reconhecendo texto…',

    'autostart.reason.packaged-only': 'disponível só no app instalado',
    'autostart.reason.unsupported': 'plataforma não suportada',

    'notify.copied': 'Texto copiado!',
    'notify.copyFailed': 'Falha ao copiar: {error}',
    'notify.autostartFailed': 'Não foi possível alterar o início automático: {error}',
    'notify.noText': 'Nenhum texto identificado na área selecionada.',
    'notify.errorDetail': 'Erro: {error}',
    'notify.captureFailed': 'Falha na captura de tela',
    'notify.overlayTimeout': 'A janela de recorte não carregou a tempo.',
    'notify.inTray': '{app} está na bandeja',
    'notify.shortcutFailed':
      'O atalho {shortcut} não pôde ser registrado. Use o menu da bandeja ou crie um atalho no sistema para o comando "glyphgrab --capture".',
    'notify.alreadyRunning': 'Já está em execução na bandeja. Use {shortcut} ou "glyphgrab --capture".',
    'notify.hyprlandTitle': 'Configure o atalho {shortcut} no Hyprland',
    'notify.hyprlandBody': 'Adicione em {file}:\n{line}',

    'error.grimMissing': 'grim não instalado',
    'error.grimInvalid': 'grim retornou dados inválidos',
    'error.hyprlandMonitor': 'monitor do Hyprland não identificado',
    'error.spectacleMissing': 'spectacle não instalado',
    'error.spectacleInvalid': 'spectacle retornou dados inválidos',
    'error.noScreens': 'nenhuma tela disponível para captura',
    'error.emptyCapture': 'captura vazia (permissão negada?)',
    'error.clipboard': 'não foi possível gravar na área de transferência',

    'overlay.select': 'Arraste para selecionar o texto',
    'overlay.cancel': 'ou botão direito para cancelar',
  },
};

const DEFAULT_LANGUAGE = 'en';

/** "pt-BR", "pt_BR.UTF-8", "PT" -> "pt"; o que não tiver catálogo -> null. */
function normalize(tag) {
  if (typeof tag !== 'string') return null;
  const base = tag.trim().toLowerCase().split(/[-_.@]/)[0];
  return Object.prototype.hasOwnProperty.call(MESSAGES, base) ? base : null;
}

/**
 * Idioma da interface.
 * @param {string[]} preferred idiomas do sistema em ordem de preferência
 *   (app.getPreferredSystemLanguages(), com app.getLocale() como reserva)
 * @param {string} [override] valor de GLYPHGRAB_LANG; ignorado se não for suportado
 */
function resolveLanguage(preferred, override) {
  const forced = normalize(override);
  if (forced) return forced;
  for (const tag of Array.isArray(preferred) ? preferred : []) {
    const lang = normalize(tag);
    if (lang) return lang;
  }
  return DEFAULT_LANGUAGE;
}

/** Retorna t(key, vars): chaves ausentes caem no inglês e, por fim, na própria chave. */
function createTranslator(lang) {
  const table = MESSAGES[lang] || MESSAGES[DEFAULT_LANGUAGE];
  return (key, vars = {}) => {
    const template = table[key] ?? MESSAGES[DEFAULT_LANGUAGE][key] ?? key;
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
    );
  };
}

module.exports = { MESSAGES, DEFAULT_LANGUAGE, resolveLanguage, createTranslator };
