const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// 1. Determine environment
const isDev = !app.isPackaged;

// 2. Start Backend Server (production / packaged only)
// In dev mode the server is started separately by the electron:dev npm script.
if (!isDev) {
    try {
        require('./server/index.js');
        console.log('Backend server started successfully.');
    } catch (err) {
        console.error('Failed to start backend server:', err);
    }
}

let mainWindow;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1440,
        height: 860,
        minWidth: 900,
        minHeight: 600,
        title: "ELRMS - Employee Leave Record Management System",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js')
        }
    });

    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
        mainWindow.webContents.openDevTools();
    } else {
        const indexPath = path.join(__dirname, 'client/dist/index.html');
        if (fs.existsSync(indexPath)) {
            mainWindow.loadFile(indexPath);
        } else {
            console.error('Frontend build not found at:', indexPath);
        }
    }

    // Email links open outside the app: Gmail compose (https://mail.google.com/mail/...) in the default
    // browser, in the Google account signed in there; mailto: in the computer's email app.
    // Only these two are handed to the system; every other link keeps the default behaviour.
    const isEmailLink = (url) => {
        if (/^mailto:/i.test(url)) return true;
        try {
            const u = new URL(url);
            return u.protocol === 'https:' && u.hostname === 'mail.google.com' && u.pathname.startsWith('/mail/');
        } catch {
            return false;
        }
    };
    const isWebLink = (url) => /^https?:\/\//i.test(url);
    // Opens a link with the computer's browser / email app; tells the user if that fails.
    const openOutside = (url) => {
        shell.openExternal(url).catch((err) => {
            console.error('Could not open the link:', err);
            if (mainWindow && !mainWindow.isDestroyed()) {
                dialog.showMessageBox(mainWindow, {
                    type: 'warning',
                    title: 'Could not open the link',
                    message: isEmailLink(url) ? 'The email could not be opened on this computer.' : 'The link could not be opened on this computer.',
                    detail: isEmailLink(url)
                        ? 'No web browser or email app answered. Use the Copy button next to the email address and paste it into your email.'
                        : 'No web browser answered. Check that this computer has a default web browser.',
                });
            }
        });
    };
    const openEmailLink = (url) => {
        if (!isEmailLink(url)) return false;
        openOutside(url);
        return true;
    };
    // New windows are never opened inside the app (they would get the app's preload bridge):
    // email links and web links go to the computer's browser / email app, everything else is refused.
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (!openEmailLink(url) && isWebLink(url)) openOutside(url);
        return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (event, url) => {
        if (openEmailLink(url)) event.preventDefault();
    });

    // Downloads (Backup Database): tell the page how the save ended, so it only says "saved" when
    // the file was really written (the user can cancel the Save dialog).
    mainWindow.webContents.session.on('will-download', (event, item, webContents) => {
        item.once('done', (e, state) => {
            if (webContents.isDestroyed()) return;
            const savePath = item.getSavePath();
            webContents.send('download-done', { state, filename: savePath ? path.basename(savePath) : item.getFilename() });
        });
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

const template = [
    {
        label: 'View',
        submenu: [
            { role: 'reload' },
            { role: 'forceReload' },
            { role: 'toggleDevTools' },
            { type: 'separator' },
            { role: 'resetZoom' },
            { role: 'zoomIn' },
            { role: 'zoomOut' },
            { type: 'separator' },
            { role: 'togglefullscreen' }
        ]
    },
    {
        label: 'Window',
        submenu: [
            { role: 'minimize' },
            { role: 'zoom' },
            { role: 'close' }
        ]
    }
];

const menu = Menu.buildFromTemplate(template);
Menu.setApplicationMenu(menu);

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (mainWindow === null) {
        createWindow();
    }
});

ipcMain.on('export-pdf', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const pdfPath = await dialog.showSaveDialog(win, {
        title: 'Save Leave Card as PDF',
        defaultPath: 'Leave_Card_Report.pdf',
        filters: [{ name: 'PDF Files', extensions: ['pdf'] }]
    });

    if (!pdfPath.canceled && pdfPath.filePath) {
        const options = {
            margins: {
                top: 0,
                bottom: 0,
                left: 0,
                right: 0
            },
            pageSize: 'A4',
            printBackground: true,
            landscape: true,
            preferCSSPageSize: true
        };

        try {
            const data = await win.webContents.printToPDF(options);
            fs.writeFileSync(pdfPath.filePath, data);
        } catch (error) {
            console.error('Failed to generate PDF:', error);
        }
    }
});
