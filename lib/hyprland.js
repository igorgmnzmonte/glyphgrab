'use strict';

/**
 * Integração com o Hyprland (sem dependência do Electron, para ser testável).
 *
 * O portal GlobalShortcuts do Hyprland não recebe o atalho que o Electron
 * registra: globalShortcut.register() retorna true, mas a tecla nunca dispara.
 * Então, no Hyprland, o atalho precisa ser um bind do próprio compositor
 * chamando "glyphgrab --capture". Este módulo monta a dica para o usuário.
 */

const fs = require('fs');
const path = require('path');

// Bits de modmask do Hyprland (iguais aos do wlroots/xkb).
const MOD_SHIFT = 1;
const MOD_CTRL = 4;

/**
 * Descobre qual arquivo de config o usuário deve editar.
 * @returns {{ kind: 'lua' | 'conf', file: string }}
 */
function detectConfig(home, exists = fs.existsSync) {
  const caelestiaUser = path.join(home, '.config', 'caelestia', 'hypr-user.lua');
  const luaMain = path.join(home, '.config', 'hypr', 'hyprland.lua');
  const confMain = path.join(home, '.config', 'hypr', 'hyprland.conf');

  if (exists(caelestiaUser)) return { kind: 'lua', file: caelestiaUser };
  if (exists(luaMain)) return { kind: 'lua', file: luaMain };
  return { kind: 'conf', file: confMain };
}

/** Escapa uma string para literal Lua entre aspas duplas. */
function luaString(s) {
  return `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Linha de config pronta para colar.
 * @param {'lua'|'conf'} kind
 * @param {string} command comando completo, ex.: "glyphgrab --capture"
 */
function bindLine(kind, command) {
  if (kind === 'lua') return `hl.bind("CTRL + SHIFT + X", hl.dsp.exec_cmd(${luaString(command)}))`;
  return `bind = CTRL SHIFT, X, exec, ${command}`;
}

/**
 * Há algum bind em Ctrl+Shift+X? Recebe a saída de `hyprctl binds -j` (string ou array).
 * Não dá para saber se ele chama o GlyphGrab (no Hyprland 0.55+ o argumento vira
 * um id numérico), mas se a combinação já está ocupada não faz sentido avisar.
 */
function hasCtrlShiftXBind(binds) {
  let list = binds;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      return false;
    }
  }
  if (!Array.isArray(list)) return false;
  return list.some(
    (b) =>
      b &&
      String(b.key || '').toLowerCase() === 'x' &&
      Number(b.modmask) === (MOD_CTRL | MOD_SHIFT) &&
      !b.submap,
  );
}

module.exports = { detectConfig, bindLine, hasCtrlShiftXBind, luaString };
