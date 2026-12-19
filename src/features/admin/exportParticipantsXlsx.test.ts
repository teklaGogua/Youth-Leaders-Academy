import { describe, expect, it } from 'vitest';
import type { Participant } from './adminApi';
import {
  buildParticipantsXlsxBytes,
  buildParticipantsXlsxFilename,
} from './exportParticipantsXlsx';

function readZipEntryNamesAndText(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, string>();
  let offset = 0;

  while (offset + 30 <= bytes.length) {
    const signature = view.getUint32(offset, true);
    if (signature !== 0x04034b50) {
      break;
    }

    const compressedSize = view.getUint32(offset + 18, true);
    const fileNameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + fileNameLength + extraLength;
    const dataEnd = dataStart + compressedSize;

    const name = decoder.decode(bytes.subarray(nameStart, nameStart + fileNameLength));
    const text = decoder.decode(bytes.subarray(dataStart, dataEnd));
    entries.set(name, text);
    offset = dataEnd;
  }

  return entries;
}

describe('participants XLSX export', () => {
  it('builds a Tbilisi-dated .xlsx filename', () => {
    const date = new Date('2026-12-19T21:30:00.000Z');
    expect(buildParticipantsXlsxFilename(date)).toBe('participants-2026-12-20.xlsx');
  });

  it('creates a valid OOXML package with Georgian participant rows', () => {
    const participants: Participant[] = [
      {
        user_id: 'user-1',
        first_name: 'ნინო',
        last_name: 'ბერიძე',
        full_name: 'ნინო ბერიძე',
        email: 'nino@example.test',
        age: 16,
        school: 'თბილისის №1 სკოლა',
        grade: '11',
        updated_at: '2026-12-19T12:00:00.000Z',
        account_status: 'active',
      },
      {
        user_id: 'user-2',
        first_name: null,
        last_name: null,
        full_name: '=SUM(A1:A2)',
        email: 'test+2@example.test',
        age: null,
        school: 'სკოლა <A> & "B" \'C\'\u0000',
        grade: null,
        updated_at: null,
        account_status: 'deactivated',
      },
    ];

    const bytes = buildParticipantsXlsxBytes(participants, new Date('2026-12-19T12:00:00.000Z'));
    const entries = readZipEntryNamesAndText(bytes);

    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    expect(Array.from(entries.keys())).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]);

    const workbookXml = entries.get('xl/workbook.xml') ?? '';
    expect(workbookXml).toContain('name="მონაწილეები"');

    const sheetXml = entries.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheetXml).toContain('სახელი');
    expect(sheetXml).toContain('ნინო');
    expect(sheetXml).toContain('ბერიძე');
    expect(sheetXml).toContain('თბილისის №1 სკოლა');
    expect(sheetXml).toContain('<c r="E2"><v>16</v></c>');
    expect(sheetXml).toContain('აქტიური');
    expect(sheetXml).toContain('დეაქტივირებული');
    expect(sheetXml).toContain('t="inlineStr"');
    expect(sheetXml).toContain('=SUM(A1:A2)');
    expect(sheetXml).not.toContain('<f>');
    expect(sheetXml).toContain('სკოლა &lt;A&gt; &amp; &quot;B&quot; &apos;C&apos;');
    expect(sheetXml).not.toContain('\u0000');
  });
});
