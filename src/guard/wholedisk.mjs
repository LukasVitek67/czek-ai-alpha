// Hledání přes celý disk nebo celou domovskou složku: na Windows vždy skončí po 2 minutách zabitím bez výsledku
// (log 20.–22. 12.: 6 z 6 příkazů, 12 minut čekání). Příkaz se neprovede a model hned dostane radu.
// `find … -maxdepth 1–4` je v pořádku. CZEK_WHOLEDISK=0 vypne.
const ROOT = String.raw`["']?(?:\/|\/c\/?|\/mnt\/c\/?|[A-Za-z]:[\\/]*|~\/?|\$HOME\/?|%USERPROFILE%[\\/]?|(?:\/c|[A-Za-z]:)[\\/]+Users(?:[\\/]+[^\s"'\\/]+)?[\\/]*)["']?`;
const FIND = new RegExp(String.raw`(?:^|[;&|(\n]\s*)find\s+(?:-[HLP]\s+)?${ROOT}(?=\s|$)([^;&|\n]*)`);
const GREP = new RegExp(String.raw`(?:^|[;&|(\n]\s*)(?:grep\s+(?:-\S+\s+)*-\w*[rR]\w*|rg)\s[^;&|\n]*\s${ROOT}(?=\s|$)`);
export const WHOLE_DISK_NOTE = 'czek-guard: this searches the whole disk or home folder; on Windows that never finishes within the 2-minute limit. Search the project folder with the glob or grep tool, add -maxdepth 3, or ask the user where the file is.';
export function wholeDisk(command) {
  if (process.env.CZEK_WHOLEDISK === '0' || process.platform !== 'win32' && process.env.CZEK_WHOLEDISK !== '1') return false;
  const c = String(command || ''), f = FIND.exec(c);
  if (f && !/-maxdepth\s+[0-4]\b/.test(f[1] || '')) return true;
  return GREP.test(c);
}
