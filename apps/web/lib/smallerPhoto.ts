// SPDX-License-Identifier: AGPL-3.0-or-later
/** A photo as the office sends it: JPEG, no longer side above 2,000 px, turned the way it was taken. Throws on a file that is no photo. */
const LONGEST = 2000;
export async function smallerPhoto(file: File): Promise<{ contentType: 'image/jpeg'; bytes: Uint8Array }> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const by = Math.min(1, LONGEST / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * by); canvas.height = Math.round(image.height * by);
  const paper = canvas.getContext('2d')!;
  paper.fillStyle = '#fff'; paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob>((done, no) => canvas.toBlob((b) => (b ? done(b) : no(new Error('not a photo'))), 'image/jpeg', 0.86));
  return { contentType: 'image/jpeg', bytes: new Uint8Array(await blob.arrayBuffer()) };
}
