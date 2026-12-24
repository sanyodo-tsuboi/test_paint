const { app, BrowserWindow, session, Menu, dialog, ipcMain } = require('electron')
const { randomUUID } = require('node:crypto')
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
    icon: path.join(__dirname, 'framecut.png'),
    width: 1480,
    height: 960,
    minWidth: 1000,
    minHeight: 700,
    backgroundColor: '#1d1f22',
    title: 'Framecut',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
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
  const filters = [
    { name: 'Photoshop PSD', extensions: ['psd'] },
    { name: 'JPEG', extensions: ['jpg', 'jpeg'] },
    { name: 'PNG', extensions: ['png'] },
    { name: 'PDF', extensions: ['pdf'] },
  ]
  let pendingSave
  ipcMain.handle('framecut:choose-save', async (event, name) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame.url !== origin ||
      typeof name !== 'string'
    )
      return
    pendingSave = undefined
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: '名前を付けて保存',
      defaultPath: path.basename(name).replace(/[<>:"/\\|?*]/g, '_') + '_編集.psd',
      filters,
    })
    if (canceled || !filePath) return
    const ext = path.extname(filePath).slice(1).toLowerCase()
    if (!filters.some((filter) => filter.extensions.includes(ext))) {
      dialog.showErrorBox(
        '保存できません',
        '拡張子は .psd、.jpg、.jpeg、.png、.pdf のいずれかを指定してください。',
      )
      return
    }
    const format = ext === 'jpeg' ? 'jpg' : ext
    // A single matching blob download may use this destination without a second prompt.
    const ticket = randomUUID() + '.' + format
    pendingSave = { ticket, filePath }
    return { format, ticket }
  })
  local.on('will-download', (event, item, contents) => {
    const filename = path.basename(item.getFilename())
    const ext = path.extname(filename).slice(1).toLowerCase()
    const filter = filters.find((filter) => filter.extensions.includes(ext))
    if (contents !== win.webContents || !item.getURL().startsWith('blob:') || !filter)
      return event.preventDefault()
    if (pendingSave && pendingSave.ticket === filename) {
      item.setSavePath(pendingSave.filePath)
      pendingSave = undefined
    } else {
      item.setSaveDialogOptions({ title: '名前を付けて保存', defaultPath: filename, filters: [filter] })
    }
    item.once('done', (_event, state) => {
      if (state === 'interrupted') dialog.showErrorBox('Framecut', 'ファイルを保存できませんでした。')
    })
  })
  win.loadFile(entry)
})
app.on('window-all-closed', () => app.quit())
