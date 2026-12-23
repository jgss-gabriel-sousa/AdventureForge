const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();

const textEncoder = new TextEncoder();

export function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function normalizeZipPath(rawPath) {
    return String(rawPath || "")
        .replace(/\\/g, "/")
        .replace(/^\/+/, "");
}

function toUint8Array(data) {
    if (data instanceof Uint8Array) {
        return data;
    }
    if (data instanceof ArrayBuffer) {
        return new Uint8Array(data);
    }
    if (typeof data === "string") {
        return textEncoder.encode(data);
    }
    return textEncoder.encode(String(data ?? ""));
}

function getDosDateTime(date = new Date()) {
    const year = Math.max(1980, date.getFullYear());
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const hours = date.getHours();
    const minutes = date.getMinutes();
    const seconds = Math.floor(date.getSeconds() / 2);

    const dosTime = (hours << 11) | (minutes << 5) | seconds;
    const dosDate = ((year - 1980) << 9) | (month << 5) | day;
    return { dosTime, dosDate };
}

export function createZipBytes(entries) {
    const list = Array.isArray(entries) ? entries : [];
    const { dosTime, dosDate } = getDosDateTime();

    const localRecords = [];
    let localSectionLength = 0;
    let centralSectionLength = 0;

    for (const entry of list) {
        if (!entry || !entry.path) continue;
        const normalizedPath = normalizeZipPath(entry.path);
        if (!normalizedPath) continue;

        const nameBytes = textEncoder.encode(normalizedPath);
        const dataBytes = toUint8Array(entry.data);
        const crc = crc32(dataBytes);
        const size = dataBytes.length;

        const localHeaderLength = 30 + nameBytes.length;
        const centralHeaderLength = 46 + nameBytes.length;

        localRecords.push({
            nameBytes,
            dataBytes,
            crc,
            size,
            localOffset: localSectionLength,
        });

        localSectionLength += localHeaderLength + size;
        centralSectionLength += centralHeaderLength;
    }

    const totalLength = localSectionLength + centralSectionLength + 22;
    const out = new Uint8Array(totalLength);
    const view = new DataView(out.buffer);

    let offset = 0;

    // 1. Local File Headers + File Data (STORE = 0, UTF-8 flag = 0x0800)
    for (const rec of localRecords) {
        view.setUint32(offset, 0x04034b50, true);
        view.setUint16(offset + 4, 20, true); // version needed to extract
        view.setUint16(offset + 6, 0x0800, true); // general purpose bit flag (UTF-8)
        view.setUint16(offset + 8, 0, true); // compression method: STORE
        view.setUint16(offset + 10, dosTime, true);
        view.setUint16(offset + 12, dosDate, true);
        view.setUint32(offset + 14, rec.crc, true);
        view.setUint32(offset + 18, rec.size, true);
        view.setUint32(offset + 22, rec.size, true);
        view.setUint16(offset + 26, rec.nameBytes.length, true);
        view.setUint16(offset + 28, 0, true); // extra field length
        offset += 30;

        out.set(rec.nameBytes, offset);
        offset += rec.nameBytes.length;

        out.set(rec.dataBytes, offset);
        offset += rec.dataBytes.length;
    }

    const centralOffset = offset;

    // 2. Central Directory Headers
    for (const rec of localRecords) {
        view.setUint32(offset, 0x02014b50, true);
        view.setUint16(offset + 4, 20, true); // version made by
        view.setUint16(offset + 6, 20, true); // version needed
        view.setUint16(offset + 8, 0x0800, true); // UTF-8
        view.setUint16(offset + 10, 0, true); // STORE
        view.setUint16(offset + 12, dosTime, true);
        view.setUint16(offset + 14, dosDate, true);
        view.setUint32(offset + 16, rec.crc, true);
        view.setUint32(offset + 20, rec.size, true);
        view.setUint32(offset + 24, rec.size, true);
        view.setUint16(offset + 28, rec.nameBytes.length, true);
        view.setUint16(offset + 30, 0, true); // extra length
        view.setUint16(offset + 32, 0, true); // comment length
        view.setUint16(offset + 34, 0, true); // disk number start
        view.setUint16(offset + 36, 0, true); // internal file attrs
        view.setUint32(offset + 38, 0, true); // external file attrs
        view.setUint32(offset + 42, rec.localOffset, true);
        offset += 46;

        out.set(rec.nameBytes, offset);
        offset += rec.nameBytes.length;
    }

    // 3. End of Central Directory (EOCD)
    view.setUint32(offset, 0x06054b50, true);
    view.setUint16(offset + 4, 0, true); // disk number
    view.setUint16(offset + 6, 0, true); // start disk
    view.setUint16(offset + 8, localRecords.length, true);
    view.setUint16(offset + 10, localRecords.length, true);
    view.setUint32(offset + 12, centralSectionLength, true);
    view.setUint32(offset + 16, centralOffset, true);
    view.setUint16(offset + 20, 0, true); // comment length

    return out;
}

export function createZipBlob(entries) {
    const bytes = createZipBytes(entries);
    return new Blob([bytes], { type: "application/zip" });
}

export function downloadBlob(blob, filename = "adventureforge-data.zip") {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1500);
}
