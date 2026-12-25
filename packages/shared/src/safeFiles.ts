// Names of files that came from someone else, before anything is written to disk.

/** Programs, scripts, and files that run or connect to something when opened. */
const RUNS =
  /\.(?:exe|com|scr|pif|cpl|msi|msp|mst|msix|msixbundle|appx|appxbundle|appinstaller|bat|cmd|ps1|psm1|psd1|ps1xml|vbs|vbe|js|jse|mjs|ws|wsf|wsh|wsc|sct|hta|jar|jnlp|py|pyw|pyz|rb|pl|sh|ahk|lnk|url|website|desktop|scf|library-ms|searchconnector-ms|search-ms|settingcontent-ms|theme|themepack|deskthemepack|reg|inf|sys|dll|ocx|drv|chm|hlp|msc|application|gadget|appref-ms|diagcab|xll|xla|xlam|wll|docm|dotm|xlsm|xltm|xlsb|pptm|potm|ppam|ppsm|sldm|slk|iqy|oqy|rqy|dqy|one|onepkg|accde|accdb|accda|mdb|mde|ade|adp|iso|img|vhd|vhdx|rdp|udl|xbap|xps|apk)$/i;

export const isRunnableFile = (name: string): boolean => RUNS.test(name.replace(/[. ]+$/, ''));

/** One part of a path, made harmless: no folders, streams, device names or invisible characters. */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .replace(/[. ]+$/, '')
    .replace(/^\.+/, '');
  const dot = cleaned.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [cleaned.slice(0, dot), cleaned.slice(dot).slice(0, 12)] : [cleaned, ''];
  const short = `${stem.slice(0, 80).trim() || 'file'}${extension}`;
  return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(short) ? `_${short}` : short;
}
