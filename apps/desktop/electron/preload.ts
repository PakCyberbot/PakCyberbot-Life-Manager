import { contextBridge, ipcRenderer } from 'electron';
import type { LifeManagerApi } from '@life-manager/core';

const api: LifeManagerApi = {
  db: {
    list: (table, where) => ipcRenderer.invoke('db:list', table, where),
    get: (table, id) => ipcRenderer.invoke('db:get', table, id),
    create: (table, row) => ipcRenderer.invoke('db:create', table, row),
    update: (table, id, patch) => ipcRenderer.invoke('db:update', table, id, patch),
    remove: (table, id) => ipcRenderer.invoke('db:remove', table, id),
    hardRemove: (table, id) => ipcRenderer.invoke('db:hardRemove', table, id),
    listDeleted: (table) => ipcRenderer.invoke('db:listDeleted', table),
    restore: (table, id) => ipcRenderer.invoke('db:restore', table, id),
  },
  settings: {
    get: (key) => ipcRenderer.invoke('settings:get', key),
    set: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  },
  system: {
    startupNotice: () => ipcRenderer.invoke('system:startupNotice'),
    hostname: () => ipcRenderer.invoke('system:hostname'),
    readFileAsBase64: (path) => ipcRenderer.invoke('system:readFileAsBase64', path),
    findLocalPaths: (paths) => ipcRenderer.invoke('system:findLocalPaths', paths),
    readFiles: (path, maxBytes) => ipcRenderer.invoke('system:readFiles', path, maxBytes),
    keepFile: (file) => ipcRenderer.invoke('system:keepFile', file),
    detectPdfReader: () => ipcRenderer.invoke('system:detectPdfReader'),
    openBookInApp: (input) => ipcRenderer.invoke('system:openBookInApp', input),
    openBookExternally: (input) => ipcRenderer.invoke('system:openBookExternally', input),
    openExternal: (url) => ipcRenderer.invoke('system:openExternal', url),
    openWebsite: (url, title) => ipcRenderer.invoke('system:openWebsite', url, title),
    onBookmarkUpdate: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: { id: string; page: number }) => callback(update);
      ipcRenderer.on('book:bookmarkUpdated', listener);
      return () => ipcRenderer.removeListener('book:bookmarkUpdated', listener);
    },
    openLocalPath: (path) => ipcRenderer.invoke('system:openLocalPath', path),
    getDeviceSettings: () => ipcRenderer.invoke('device:get'),
    setDeviceSettings: (patch) => ipcRenderer.invoke('device:set', patch),
    onOpenRequest: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, request: Parameters<typeof callback>[0]) => callback(request);
      ipcRenderer.on('app:open', listener);
      return () => ipcRenderer.removeListener('app:open', listener);
    },
    printPage: (size) => ipcRenderer.invoke('system:printPage', size),
    saveFile: (file) => ipcRenderer.invoke('system:saveFile', file),
  },
  dialog: {
    pickPdf: () => ipcRenderer.invoke('dialog:pickPdf'),
    pickExecutable: () => ipcRenderer.invoke('dialog:pickExecutable'),
    pickFileOrFolder: (kind) => ipcRenderer.invoke('dialog:pickFileOrFolder', kind),
  },
  media: {
    fetchPageHtml: (url) => ipcRenderer.invoke('media:fetchPageHtml', url),
    fetchYouTubeThumbnail: (url) => ipcRenderer.invoke('media:fetchYouTubeThumbnail', url),
    fetchImageAsDataUri: (url) => ipcRenderer.invoke('media:fetchImageAsDataUri', url),
    fetchWikipediaThumbnail: (title, type) => ipcRenderer.invoke('media:fetchWikipediaThumbnail', title, type),
    fetchWebPreview: (url) => ipcRenderer.invoke('media:fetchWebPreview', url),
  },
  drive: {
    status: () => ipcRenderer.invoke('drive:status'),
    connect: () => ipcRenderer.invoke('drive:connect'),
    disconnect: () => ipcRenderer.invoke('drive:disconnect'),
    push: () => ipcRenderer.invoke('drive:push'),
    pull: () => ipcRenderer.invoke('drive:pull'),
    uploadBookFile: (base64, filename) => ipcRenderer.invoke('drive:uploadBookFile', base64, filename),
    downloadBookFile: (driveFileId, bookId) => ipcRenderer.invoke('drive:downloadBookFile', driveFileId, bookId),
    syncNow: () => ipcRenderer.invoke('drive:syncNow'),
    resolveConflict: (choice) => ipcRenderer.invoke('drive:resolve', choice),
    getSyncState: () => ipcRenderer.invoke('drive:syncState'),
    onSyncState: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof callback>[0]) => callback(state);
      ipcRenderer.on('drive:syncState', listener);
      return () => ipcRenderer.removeListener('drive:syncState', listener);
    },
    onDataChanged: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('drive:dataChanged', listener);
      return () => ipcRenderer.removeListener('drive:dataChanged', listener);
    },
  },
  updates: {
    status: () => ipcRenderer.invoke('updates:status'),
    check: () => ipcRenderer.invoke('updates:check'),
    install: () => ipcRenderer.invoke('updates:install'),
    onChange: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, status: Parameters<typeof callback>[0]) => callback(status);
      ipcRenderer.on('updates:changed', listener);
      return () => ipcRenderer.removeListener('updates:changed', listener);
    },
  },
  storage: {
    usage: () => ipcRenderer.invoke('storage:usage'),
    cleanUp: () => ipcRenderer.invoke('storage:cleanUp'),
  },
  backup: {
    exportDatabase: (password) => ipcRenderer.invoke('db:export', password),
    importDatabase: () => ipcRenderer.invoke('db:import'),
    unlockImport: (password) => ipcRenderer.invoke('db:unlockImport', password),
    list: () => ipcRenderer.invoke('backup:list'),
    create: () => ipcRenderer.invoke('backup:create'),
    restore: (id) => ipcRenderer.invoke('backup:restore', id),
  },
  news: {
    fetch: (categoryId) => ipcRenderer.invoke('news:fetch', categoryId),
  },
  entertainment: {
    generateVerdict: (title, type) => ipcRenderer.invoke('entertainment:generateVerdict', { title, type }),
  },
  earningWays: {
    suggest: () => ipcRenderer.invoke('earningWays:suggest'),
    generateGuide: (title, category) => ipcRenderer.invoke('earningWays:generateGuide', { title, category }),
  },
  jobs: {
    fetch: (searchId) => ipcRenderer.invoke('jobs:fetch', searchId),
  },
  food: {
    generateInfo: (name, quantity) => ipcRenderer.invoke('food:generateInfo', { name, quantity }),
  },
  ai: {
    getStatus: () => ipcRenderer.invoke('ai:getStatus'),
    checkStatus: () => ipcRenderer.invoke('ai:checkStatus'),
    listModels: (provider) => ipcRenderer.invoke('ai:listModels', provider),
    target: () => ipcRenderer.invoke('ai:target'),
    ask: (prompt) => ipcRenderer.invoke('ai:ask', prompt),
    onStatusChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, status: Parameters<typeof callback>[0]) => callback(status);
      ipcRenderer.on('ai:statusChanged', listener);
      return () => ipcRenderer.removeListener('ai:statusChanged', listener);
    },
  },
  vault: {
    status: () => ipcRenderer.invoke('vault:status'),
    known: () => ipcRenderer.invoke('vault:known'),
    choose: (path) => ipcRenderer.invoke('vault:choose', path),
    forget: () => ipcRenderer.invoke('vault:forget'),
    setEditable: (editable) => ipcRenderer.invoke('vault:setEditable', editable),
    list: () => ipcRenderer.invoke('vault:list'),
    read: (file) => ipcRenderer.invoke('vault:read', file),
    readAsset: (file) => ipcRenderer.invoke('vault:readAsset', file),
    write: (file, text, modified) => ipcRenderer.invoke('vault:write', file, text, modified),
    create: (folder, name, kind, text) => ipcRenderer.invoke('vault:create', folder, name, kind, text),
    remove: (file) => ipcRenderer.invoke('vault:remove', file),
    open: (file) => ipcRenderer.invoke('vault:open', file),
  },
};

contextBridge.exposeInMainWorld('api', api);
