import { blobToDataUrl, dataUrlToBlob } from './photoStore';

// Même scope que L'Appli Familiale pour partager Maison/garden.json & Maison/photos/ sans doublons
const SCOPES = 'https://www.googleapis.com/auth/drive';

export class GoogleDriveAdapter {
  constructor() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
  }

  isConnected() {
    return Boolean(this.accessToken && Date.now() < this.tokenExpiresAt);
  }

  async loadGisScript() {
    if (window.google?.accounts?.oauth2) return;
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Impossible de charger Google Identity Services (hors-ligne).'));
      document.head.appendChild(s);
    });
  }

  async signIn(clientId, forceConsent = false) {
    if (!clientId || !clientId.trim()) {
      throw new Error('Renseignez votre identifiant Client OAuth Google (le même que L’Appli Familiale).');
    }
    await this.loadGisScript();
    return new Promise((resolve, reject) => {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId.trim(),
        scope: SCOPES,
        callback: (resp) => {
          if (resp.error) {
            reject(new Error(resp.error_description || resp.error));
            return;
          }
          this.accessToken = resp.access_token;
          this.tokenExpiresAt = Date.now() + (resp.expires_in - 60) * 1000;
          resolve(true);
        },
      });
      tokenClient.requestAccessToken({ prompt: forceConsent ? 'consent' : '' });
    });
  }

  signOut() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
  }

  async driveFetch(url, options = {}) {
    if (!this.isConnected()) throw new Error('Non connecté à Google Drive.');
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Erreur Google Drive (${res.status}) : ${txt.slice(0, 140)}`);
    }
    return res;
  }

  async findAllFilesInFolder(folderId, filename, mimeType = null) {
    const mimeClause = mimeType ? ` and mimeType='${mimeType}'` : '';
    const q = encodeURIComponent(
      `name='${filename}' and '${folderId}' in parents and trashed=false${mimeClause}`
    );
    const res = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,size)&supportsAllDrives=true&includeItemsFromAllDrives=true`
    );
    const data = await res.json();
    return data.files || [];
  }

  async readJsonById(fileId) {
    const res = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`
    );
    return await res.json();
  }

  async writeJsonFile(folderId, filename, payload, existingId = null) {
    const bodyStr = JSON.stringify(payload, null, 2);
    if (existingId) {
      const res = await this.driveFetch(
        `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media&supportsAllDrives=true`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: bodyStr,
        }
      );
      return await res.json();
    }
    const metadata = { name: filename, parents: [folderId], mimeType: 'application/json' };
    const boundary = 'jardin_boundary_' + Date.now();
    const multipart =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${bodyStr}\r\n--${boundary}--`;
    const res = await this.driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: multipart,
      }
    );
    return await res.json();
  }

  async ensurePhotosFolder(parentFolderId) {
    const existing = await this.findAllFilesInFolder(
      parentFolderId,
      'photos',
      'application/vnd.google-apps.folder'
    );
    if (existing[0]) return existing[0].id;
    const res = await this.driveFetch(
      'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'photos',
          mimeType: 'application/vnd.google-apps.folder',
          parents: [parentFolderId],
        }),
      }
    );
    const created = await res.json();
    return created.id;
  }

  async uploadPhotoToDrive(photosFolderId, photoId, dataUrl) {
    const filename = `garden-${photoId}.jpg`;
    const existing = await this.findAllFilesInFolder(photosFolderId, filename);
    if (existing[0]) return existing[0].id;
    const blob = dataUrlToBlob(dataUrl);
    const form = new FormData();
    form.append(
      'metadata',
      new Blob([JSON.stringify({ name: filename, parents: [photosFolderId], mimeType: 'image/jpeg' })], {
        type: 'application/json',
      })
    );
    form.append('file', blob, filename);
    const res = await this.driveFetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true',
      { method: 'POST', body: form }
    );
    const created = await res.json();
    return created.id;
  }

  async downloadPhotoFromDrive(fileId) {
    const res = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`
    );
    const blob = await res.blob();
    return await blobToDataUrl(blob);
  }
}
