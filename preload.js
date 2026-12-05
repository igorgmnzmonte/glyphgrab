'use strict';

/**
 * Ponte mínima e explícita entre o overlay (renderer isolado e em sandbox)
 * e o processo principal. Nenhuma API do Node/Electron é exposta diretamente.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld(
  'glyphgrab',
  Object.freeze({
    /** @returns {Promise<{png: Uint8Array, scaleFactor: number, width: number, height: number}>} */
    getCapture: () => ipcRenderer.invoke('overlay:get-capture'),
    /** A imagem congelada já foi pintada: o main pode exibir a janela. */
    ready: () => ipcRenderer.send('overlay:ready'),
    /** Esconde a janela imediatamente (o recorte termina em segundo plano). */
    hide: () => ipcRenderer.send('overlay:hide'),
    /** Envia o PNG recortado/pré-processado para OCR. */
    submit: (pngBytes) => ipcRenderer.send('overlay:submit', pngBytes),
    /** Cancela e fecha o overlay. */
    cancel: () => ipcRenderer.send('overlay:cancel'),
  }),
);
