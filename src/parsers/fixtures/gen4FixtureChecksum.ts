import { Buffer } from "buffer";

const crc16Ccitt = (buffer: Buffer) => {
    let crc = 0xffff;
    for (let i = 0; i < buffer.length; i++) {
        crc ^= buffer[i] << 8;
        for (let b = 0; b < 8; b++) {
            const carry = crc & 0x8000;
            crc = (crc << 1) & 0xffff;
            if (carry) crc ^= 0x1021;
        }
    }
    return crc & 0xffff;
};

export const refreshBlockChecksum = (
    buffer: Buffer,
    blockStart: number,
    blockSize: number,
    checksumFooterSize: number,
) => {
    const checksum = crc16Ccitt(
        buffer.subarray(blockStart, blockStart + blockSize - checksumFooterSize),
    );
    buffer.writeUInt16LE(checksum, blockStart + blockSize - 0x02);
};
