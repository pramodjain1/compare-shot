export async function stitchFrames(frames, width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("This browser could not create a screenshot canvas.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);

  let drawnTo = 0;
  for (const frame of frames) {
    if (frame.y >= height) continue;
    const image = await createImageBitmap(frame.blob);
    const cropTop = Math.max(0, drawnTo - frame.y);
    const destinationY = frame.y + cropTop;
    const cropHeight = Math.min(image.height - cropTop, height - destinationY);
    if (cropHeight > 0) {
      const cropWidth = Math.min(image.width, width);
      context.drawImage(image, 0, cropTop, cropWidth, cropHeight, 0, destinationY, cropWidth, cropHeight);
      drawnTo = Math.max(drawnTo, destinationY + cropHeight);
    }
    image.close();
  }
  return canvas.convertToBlob({ type: "image/png" });
}
