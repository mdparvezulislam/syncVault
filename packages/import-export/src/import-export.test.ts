import { describe, expect, it } from 'vitest';
import { createNewVault } from '@syncvault/crypto-web';
import {
  createEncryptedBackup,
  exportBookmarksToNetscapeHtml,
  exportLoginsToCsv,
  parseNetscapeBookmarksHtml,
  parsePasswordsCsv,
  restoreEncryptedBackup,
} from './index';

describe('import-export', () => {
  it('auto-detects Chrome CSV, handles quoted commas, and round-trips', () => {
    const csv = [
      'name,url,username,password,note',
      '"GitHub, Inc.",https://github.com/login,alice@example.com,"P@ss,word""1!",Work account',
      'Example,https://example.com,bob,secret123,',
    ].join('\n');

    const parsed = parsePasswordsCsv(csv);
    expect(parsed.format).toBe('chrome');
    expect(parsed.items.length).toBe(2);
    expect(parsed.items[0]!.title).toBe('GitHub, Inc.');
    expect(parsed.items[0]!.password).toBe('P@ss,word"1!');

    const exported = exportLoginsToCsv(parsed.items);
    const reparsed = parsePasswordsCsv(exported);
    expect(reparsed.items.length).toBe(2);
    expect(reparsed.items[0]!.password).toBe('P@ss,word"1!');
  });

  it('auto-detects Bitwarden CSV format', () => {
    const csv = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nWork,0,login,GitLab,, ,0,https://gitlab.com,alice,pw123,JBSWY3DPEHPK3PXP';
    const parsed = parsePasswordsCsv(csv);
    expect(parsed.format).toBe('bitwarden');
    expect(parsed.items[0]!.totp?.secret).toBe('JBSWY3DPEHPK3PXP');
  });

  it('round-trips Netscape Bookmark HTML preserving nested folders', () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>Engineering</H3>
  <DL><p>
    <DT><A HREF="https://developer.mozilla.org/" TAGS="docs,web">MDN Web Docs</A>
    <DD>Reference documentation
  </DL><p>
  <DT><A HREF="javascript:alert(1)">Bad Link</A>
</DL><p>`;

    const parsed = parseNetscapeBookmarksHtml(html);
    expect(parsed.folders.length).toBe(1);
    expect(parsed.folders[0]!.name).toBe('Engineering');
    expect(parsed.bookmarks.length).toBe(1); // javascript: link stripped safely
    expect(parsed.bookmarks[0]!.description).toBe('Reference documentation');
    expect(parsed.bookmarks[0]!.folderId).toBe(parsed.folders[0]!.id);

    const exported = exportBookmarksToNetscapeHtml(parsed.bookmarks, parsed.folders);
    const reparsed = parseNetscapeBookmarksHtml(exported);
    expect(reparsed.folders[0]!.name).toBe('Engineering');
    expect(reparsed.bookmarks[0]!.title).toBe('MDN Web Docs');
  });

  it('creates and restores encrypted .syncvault backup', async () => {
    const { keys } = await createNewVault('BackupPass!2026', { kdfIterations: 10_000 });
    const vault = {
      vaultId: keys.vaultId,
      logins: [],
      notes: [],
      bookmarks: [],
      folders: [],
    };
    const backup = await createEncryptedBackup(vault, keys);
    expect(backup.format).toBe('syncvault-encrypted-backup');
    const restored = await restoreEncryptedBackup(backup, keys);
    expect(restored.vaultId).toBe(keys.vaultId);
  });
});
