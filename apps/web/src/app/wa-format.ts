import { Pipe, PipeTransform } from '@angular/core';

/** WhatsApp-style formatting (*bold*, _italic_, ~strike~, ```mono```) with HTML escaped first. */
export function waFormat(text: string | null | undefined): string {
  if (!text) return '';
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc
    .replace(/```([\s\S]+?)```/g, '<code>$1</code>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:]|$)/g, '$1<b>$2</b>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:]|$)/g, '$1<i>$2</i>')
    .replace(/(^|[\s(])~([^~\n]+)~(?=[\s).,!?:]|$)/g, '$1<s>$2</s>')
    .replace(/\n/g, '<br>');
}

@Pipe({ name: 'wa' })
export class WaFormatPipe implements PipeTransform {
  transform(v: string | null | undefined): string {
    return waFormat(v);
  }
}

export function initials(name: string): string {
  const parts = name
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .split(/\s+/);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}

export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}
