const { app, BrowserWindow, session, Menu, dialog } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
app.setName('Framecut')
app.enableSandbox()
for (const flag of [
  'disable-background-networking',
  'disable-component-update',
  'disable-domain-reliability',
  'disable-sync',
  'no-pings',
  'no-proxy-server',
])
  app.commandLine.appendSwitch(flag)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  const entry = path.join(__dirname, 'index.html')
  const origin = pathToFileURL(entry).href
  const local = session.defaultSession
  local.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
  local.setPermissionCheckHandler(() => false)
  local.webRequest.onBeforeRequest(({ url }, reply) => {
    reply({ cancel: url !== origin && !url.startsWith('blob:') && !url.startsWith('data:') })
  })
  const win = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 1000,
    minHeight: 700,
    backgroundColor: '#1d1f22',
    title: 'Framecut',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: false,
      navigateOnDragDrop: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-prevent-unload', (event) => {
    const answer = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['編集に戻る', '終了'],
      cancelId: 0,
      message: '保存していない変更がある可能性があります。終了しますか？',
    })
    if (answer === 1) event.preventDefault()
  })
  local.on('will-download', (event, item) => {
    const filename = path.basename(item.getFilename())
    if (!item.getURL().startsWith('blob:') || !/\.(psd|jpg|png)$/i.test(filename))
      return event.preventDefault()
    item.setSaveDialogOptions({ title: '名前を付けて保存', defaultPath: filename })
    item.once('done', (_event, state) => {
      if (state === 'interrupted') dialog.showErrorBox('Framecut', 'ファイルを保存できませんでした。')
    })
  })
  win.loadFile(entry)
})
app.on('window-all-closed', () => app.quit())
