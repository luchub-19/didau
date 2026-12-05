// QR thật trên vé (quét → mở link phòng). Trả về path SVG để vẽ vector, không cần ảnh/canvas nên `html-to-image`
// chụp sắc nét ở mọi tỉ lệ. Chỉ thẻ xuất ảnh dùng nên thư viện nằm trong chunk lười của modal.
import qrcode from 'qrcode-generator';

export interface QrPath {
  /** Số ô mỗi cạnh (viewBox `0 0 size size`). */
  size: number;
  /** Path các ô tối, gộp ô liền nhau theo hàng ngang cho ngắn. */
  d: string;
}

/** Mã hoá `text` (mức sửa lỗi M) thành path SVG. Chuỗi rỗng → null. */
export function qrPath(text: string): QrPath | null {
  if (!text) return null;
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < size; r += 1) {
    let c = 0;
    while (c < size) {
      if (!qr.isDark(r, c)) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < size && qr.isDark(r, c)) c += 1;
      d += `M${start} ${r}h${c - start}v1h-${c - start}z`;
    }
  }
  return { size, d };
}
