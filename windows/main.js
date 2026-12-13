/* OpenRoad GT (Ferrari) - Electron 启动器 */
const { app, BrowserWindow } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

function createWindow() {
  const win = new BrowserWindow({
    width: 1480,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#05070c',
    autoHideMenuBar: true,
    title: 'OpenRoad GT',
    icon: path.join(__dirname, 'icon.ico'),
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'game.html'));
  win.once('ready-to-show', function () {
    win.show();
    win.maximize();
  });
  win.webContents.setWindowOpenHandler(function () { return { action: 'deny' }; });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', function () { app.quit(); });
