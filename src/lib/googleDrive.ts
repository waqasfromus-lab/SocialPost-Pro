export interface DriveMediaFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  webViewLink: string;
  thumbnailLink: string;
  createdTime: string;
  modifiedTime: string;
}

const DRIVE_FOLDER_NAME = 'SocialPost Pro Media';
let cachedFolderId: string | null = null;

function buildAuthHeaders(accessToken: string, extra?: Record<string, string>): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  };
}

export function resetDriveFolderCache(): void {
  cachedFolderId = null;
}

export async function ensureAppDriveFolder(accessToken: string): Promise<string> {
  if (cachedFolderId) return cachedFolderId;

  const q = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  const listResp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    { headers: buildAuthHeaders(accessToken) },
  );
  if (listResp.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!listResp.ok) {
    throw new Error('Could not access Google Drive folder.');
  }
  const listData = (await listResp.json()) as { files?: Array<{ id: string; name: string }> };
  if (listData.files && listData.files.length > 0 && listData.files[0].id) {
    cachedFolderId = listData.files[0].id;
    return cachedFolderId;
  }

  const createResp = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: buildAuthHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (createResp.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!createResp.ok) {
    throw new Error('Could not create "SocialPost Pro Media" folder in Google Drive.');
  }
  const created = (await createResp.json()) as { id?: string };
  if (!created.id) {
    throw new Error('Google Drive did not return a folder ID.');
  }
  cachedFolderId = created.id;
  return cachedFolderId;
}

export async function uploadMediaToDrive(
  accessToken: string,
  file: File,
  displayTitle?: string,
): Promise<DriveMediaFile> {
  const folderId = await ensureAppDriveFolder(accessToken);
  const cleanName = (displayTitle?.trim() || file.name || 'socialpost-media').slice(0, 180);
  const extMatch = file.name.match(/\.[a-zA-Z0-9]+$/);
  const finalName =
    extMatch && !cleanName.toLowerCase().endsWith(extMatch[0].toLowerCase())
      ? `${cleanName}${extMatch[0]}`
      : cleanName;

  const metadata = {
    name: finalName,
    mimeType: file.type || 'application/octet-stream',
    parents: [folderId],
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  const resp = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,thumbnailLink,createdTime,modifiedTime',
    {
      method: 'POST',
      headers: buildAuthHeaders(accessToken),
      body: form,
    },
  );
  if (resp.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(errText || 'Failed to upload file to Google Drive.');
  }
  const d = (await resp.json()) as Record<string, unknown>;
  return {
    id: String(d.id || ''),
    name: String(d.name || finalName),
    mimeType: String(d.mimeType || file.type || 'application/octet-stream'),
    size: Number(d.size || file.size || 0),
    webViewLink: String(d.webViewLink || ''),
    thumbnailLink: String(d.thumbnailLink || ''),
    createdTime: String(d.createdTime || new Date().toISOString()),
    modifiedTime: String(d.modifiedTime || new Date().toISOString()),
  };
}

export async function listAppDriveFiles(accessToken: string): Promise<DriveMediaFile[]> {
  const folderId = await ensureAppDriveFolder(accessToken);
  const q = encodeURIComponent(
    `'${folderId}' in parents and trashed = false and (mimeType contains 'video/' or mimeType contains 'image/')`,
  );
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime desc&pageSize=100&fields=files(id,name,mimeType,size,webViewLink,thumbnailLink,createdTime,modifiedTime)`,
    { headers: buildAuthHeaders(accessToken) },
  );
  if (resp.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!resp.ok) {
    throw new Error('Could not load files from Google Drive.');
  }
  const data = (await resp.json()) as { files?: Array<Record<string, unknown>> };
  return (data.files || []).map((d) => ({
    id: String(d.id || ''),
    name: String(d.name || 'Media File'),
    mimeType: String(d.mimeType || 'video/mp4'),
    size: Number(d.size || 0),
    webViewLink: String(d.webViewLink || ''),
    thumbnailLink: String(d.thumbnailLink || ''),
    createdTime: String(d.createdTime || new Date().toISOString()),
    modifiedTime: String(d.modifiedTime || new Date().toISOString()),
  }));
}

export async function renameDriveFile(
  accessToken: string,
  fileId: string,
  newName: string,
): Promise<DriveMediaFile> {
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,webViewLink,thumbnailLink,createdTime,modifiedTime`,
    {
      method: 'PATCH',
      headers: buildAuthHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: newName.slice(0, 180) }),
    },
  );
  if (resp.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!resp.ok) {
    throw new Error('Could not rename file in Google Drive.');
  }
  const d = (await resp.json()) as Record<string, unknown>;
  return {
    id: String(d.id || fileId),
    name: String(d.name || newName),
    mimeType: String(d.mimeType || 'video/mp4'),
    size: Number(d.size || 0),
    webViewLink: String(d.webViewLink || ''),
    thumbnailLink: String(d.thumbnailLink || ''),
    createdTime: String(d.createdTime || new Date().toISOString()),
    modifiedTime: String(d.modifiedTime || new Date().toISOString()),
  };
}

export async function updateDriveFileContent(
  accessToken: string,
  fileId: string,
  file: File,
  newName?: string,
): Promise<DriveMediaFile> {
  const metadata: Record<string, string> = {
    mimeType: file.type || 'application/octet-stream',
  };
  if (newName?.trim()) {
    metadata.name = newName.trim().slice(0, 180);
  }
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  const resp = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,thumbnailLink,createdTime,modifiedTime`,
    {
      method: 'PATCH',
      headers: buildAuthHeaders(accessToken),
      body: form,
    },
  );
  if (resp.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!resp.ok) {
    throw new Error('Could not update edited file in Google Drive.');
  }
  const d = (await resp.json()) as Record<string, unknown>;
  return {
    id: String(d.id || fileId),
    name: String(d.name || file.name),
    mimeType: String(d.mimeType || file.type || 'application/octet-stream'),
    size: Number(d.size || file.size || 0),
    webViewLink: String(d.webViewLink || ''),
    thumbnailLink: String(d.thumbnailLink || ''),
    createdTime: String(d.createdTime || new Date().toISOString()),
    modifiedTime: String(d.modifiedTime || new Date().toISOString()),
  };
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: buildAuthHeaders(accessToken),
    },
  );
  if (resp.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!resp.ok && resp.status !== 404) {
    throw new Error('Could not delete file from Google Drive.');
  }
}

export async function downloadDriveFileBlob(accessToken: string, fileId: string): Promise<Blob> {
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: buildAuthHeaders(accessToken),
    },
  );
  if (resp.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!resp.ok) {
    throw new Error('Could not download file from Google Drive.');
  }
  return resp.blob();
}
