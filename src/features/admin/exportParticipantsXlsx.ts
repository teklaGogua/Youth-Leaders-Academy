import { formatDate, type Participant } from './adminApi';

type ZipEntry = {
  name: string;
  data: Uint8Array;
};

type WorksheetColumn = {
  header: string;
  width: number;
};

const xlsxMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const worksheetColumns: WorksheetColumn[] = [
  { header: 'სახელი', width: 20 },
  { header: 'გვარი', width: 22 },
  { header: 'სრული სახელი', width: 28 },
  { header: 'ელფოსტა', width: 30 },
  { header: 'ასაკი', width: 10 },
  { header: 'სკოლა', width: 28 },
  { header: 'კლასი', width: 12 },
  { header: 'სტატუსი', width: 18 },
  { header: 'განახლების თარიღი', width: 20 },
];

const accountStatusLabels: Record<Participant['account_status'], string> = {
  active: 'აქტიური',
  deactivated: 'დეაქტივირებული',
};

const textEncoder = new TextEncoder();

const crc32Table = createCrc32Table();

function createCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);

  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((value & 1) === 1) {
        value = 0xedb88320 ^ (value >>> 1);
      } else {
        value >>>= 1;
      }
    }
    table[index] = value >>> 0;
  }

  return table;
}

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;

  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index];
    crc = crc32Table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function isAllowedXmlChar(charCode: number): boolean {
  return (
    charCode === 0x09 ||
    charCode === 0x0a ||
    charCode === 0x0d ||
    (charCode >= 0x20 && charCode <= 0xd7ff) ||
    (charCode >= 0xe000 && charCode <= 0xfffd) ||
    (charCode >= 0x10000 && charCode <= 0x10ffff)
  );
}

function escapeXml(value: string): string {
  let result = '';

  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || !isAllowedXmlChar(codePoint)) {
      continue;
    }

    if (character === '&') {
      result += '&amp;';
    } else if (character === '<') {
      result += '&lt;';
    } else if (character === '>') {
      result += '&gt;';
    } else if (character === '"') {
      result += '&quot;';
    } else if (character === "'") {
      result += '&apos;';
    } else {
      result += character;
    }
  }

  return result;
}

function toExcelColumnName(columnIndex: number): string {
  let index = columnIndex;
  let name = '';

  while (index >= 0) {
    name = String.fromCharCode((index % 26) + 65) + name;
    index = Math.floor(index / 26) - 1;
  }

  return name;
}

function buildTextCell(reference: string, value: string, styleIndex?: number): string {
  const styleAttribute = styleIndex === undefined ? '' : ` s="${styleIndex}"`;
  const escaped = escapeXml(value);
  // inlineStr stores text literally so Excel will not evaluate values starting with =, +, -, or @.
  return `<c r="${reference}" t="inlineStr"${styleAttribute}><is><t xml:space="preserve">${escaped}</t></is></c>`;
}

function buildNumberCell(reference: string, value: number): string {
  return `<c r="${reference}"><v>${value}</v></c>`;
}

function buildHeaderRow(): string {
  const cells = worksheetColumns.map((column, columnIndex) => {
    const reference = `${toExcelColumnName(columnIndex)}1`;
    return buildTextCell(reference, column.header, 1);
  });

  return `<row r="1" ht="24" customHeight="1">${cells.join('')}</row>`;
}

function buildParticipantRow(participant: Participant, rowIndex: number): string {
  const rowNumber = rowIndex + 2;
  const values: Array<string | number | null> = [
    participant.first_name ?? '',
    participant.last_name ?? '',
    participant.full_name ?? '',
    participant.email ?? '',
    participant.age ?? null,
    participant.school ?? '',
    participant.grade ?? '',
    accountStatusLabels[participant.account_status],
    participant.updated_at ? formatDate(participant.updated_at) : '',
  ];

  const cells = values.map((value, columnIndex) => {
    const reference = `${toExcelColumnName(columnIndex)}${rowNumber}`;
    if (typeof value === 'number' && Number.isFinite(value)) {
      return buildNumberCell(reference, value);
    }
    return buildTextCell(reference, value === null ? '' : String(value));
  });

  return `<row r="${rowNumber}">${cells.join('')}</row>`;
}

function buildColumnDefinitions(): string {
  const definitions = worksheetColumns.map(
    (column, columnIndex) =>
      `<col min="${columnIndex + 1}" max="${columnIndex + 1}" width="${column.width}" customWidth="1"/>`,
  );

  return `<cols>${definitions.join('')}</cols>`;
}

function buildWorksheetXml(participants: Participant[]): string {
  const lastColumn = toExcelColumnName(worksheetColumns.length - 1);
  const lastRow = participants.length + 1;
  const dimensionRef = `A1:${lastColumn}${lastRow}`;
  const headerRow = buildHeaderRow();
  const dataRows = participants.map((participant, index) =>
    buildParticipantRow(participant, index),
  );

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<dimension ref="${dimensionRef}"/>`,
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    '<sheetFormatPr defaultRowHeight="20"/>',
    buildColumnDefinitions(),
    `<sheetData>${headerRow}${dataRows.join('')}</sheetData>`,
    `<autoFilter ref="${dimensionRef}"/>`,
    '</worksheet>',
  ].join('');
}

function buildContentTypesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '</Types>',
  ].join('');
}

function buildRootRelsXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('');
}

function buildWorkbookXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets><sheet name="მონაწილეები" sheetId="1" r:id="rId1"/></sheets>',
    '</workbook>',
  ].join('');
}

function buildWorkbookRelsXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>',
  ].join('');
}

function buildStylesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<fonts count="2">',
    '<font><sz val="11"/><name val="Noto Sans Georgian"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF1A2A58"/><name val="Noto Sans Georgian"/></font>',
    '</fonts>',
    '<fills count="3">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF1F8"/><bgColor indexed="64"/></patternFill></fill>',
    '</fills>',
    '<borders count="2">',
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD0D9"/></bottom><diagonal/></border>',
    '</borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="2">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>',
    '</cellXfs>',
    '</styleSheet>',
  ].join('');
}

function toDosDateTime(date: Date): { dosDate: number; dosTime: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  return {
    dosTime: (hours << 11) | (minutes << 5) | seconds,
    dosDate: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function buildZipArchive(entries: ZipEntry[], timestamp: Date): Uint8Array {
  const { dosDate, dosTime } = toDosDateTime(timestamp);
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = textEncoder.encode(entry.name);
    const crc32 = computeCrc32(entry.data);
    const size = entry.data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, dosTime, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, crc32, true);
    localView.setUint32(18, size, true);
    localView.setUint32(22, size, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, dosTime, true);
    centralView.setUint16(14, dosDate, true);
    centralView.setUint32(16, crc32, true);
    centralView.setUint32(20, size, true);
    centralView.setUint32(24, size, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, entry.data);
    centralParts.push(centralHeader);
    offset += localHeader.length + size;
  }

  const centralDirectorySize = centralParts.reduce((total, part) => total + part.length, 0);
  const endOfCentralDirectory = new Uint8Array(22);
  const endView = new DataView(endOfCentralDirectory.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralDirectorySize, true);
  endView.setUint32(16, offset, true);
  endView.setUint16(20, 0, true);

  const totalLength = offset + centralDirectorySize + endOfCentralDirectory.length;
  const archive = new Uint8Array(totalLength);
  let cursor = 0;

  for (const part of localParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }

  for (const part of centralParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }

  archive.set(endOfCentralDirectory, cursor);
  return archive;
}

export function buildParticipantsXlsxFilename(date: Date = new Date()): string {
  const formattedDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tbilisi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

  return `participants-${formattedDate}.xlsx`;
}

export function buildParticipantsXlsxBytes(
  participants: Participant[],
  timestamp: Date = new Date(),
): Uint8Array {
  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: textEncoder.encode(buildContentTypesXml()) },
    { name: '_rels/.rels', data: textEncoder.encode(buildRootRelsXml()) },
    { name: 'xl/workbook.xml', data: textEncoder.encode(buildWorkbookXml()) },
    { name: 'xl/_rels/workbook.xml.rels', data: textEncoder.encode(buildWorkbookRelsXml()) },
    { name: 'xl/styles.xml', data: textEncoder.encode(buildStylesXml()) },
    { name: 'xl/worksheets/sheet1.xml', data: textEncoder.encode(buildWorksheetXml(participants)) },
  ];

  return buildZipArchive(entries, timestamp);
}

export function downloadParticipantsXlsx(
  participants: Participant[],
  timestamp: Date = new Date(),
): void {
  const bytes = buildParticipantsXlsxBytes(participants, timestamp);
  const blob = new Blob([new Uint8Array(bytes)], { type: xlsxMimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = objectUrl;
  link.download = buildParticipantsXlsxFilename(timestamp);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Defer revocation so browsers finish starting the download before the URL is freed.
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
}
