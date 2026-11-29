// Convert Sirocco's baked-in map to an RGBA weather layer before uploading it.
// Retain stationary echoes. Frame-to-frame differences cannot identify persistent rain.
// Enhanced IR colors measured in the world, Atlantic, Africa and Asia GIF palettes.
const siroccoIrColors = new Set([
  [0,224,0],[0,224,46],[0,224,92],[0,224,138],[0,224,184],[0,224,224],
  [37,224,224],[74,224,224],[111,224,224],[148,224,224],[185,224,224],
  [32,232,0],[64,240,0],[96,248,0],[128,255,0],[160,255,0],[192,255,0],[224,255,0],
  [255,255,0],[255,230,0],[255,207,0],[255,184,0],[255,161,0],[255,138,0],
  [255,115,0],[255,92,0],[255,69,0],[255,46,0],[255,23,0],[255,0,0],
  [244,0,21],[233,0,42],[222,0,63],[211,0,84],[201,0,106],[190,0,127],
  [179,0,148],[169,0,170],[158,0,191],[147,0,212],[137,0,234],
  [144,32,255],[160,64,255],[176,96,255],[192,128,255],[208,160,255],
  [224,192,255],[240,224,255]
].map(([r,g,b]) => (r << 16) | (g << 8) | b));

const siroccoRadarMapColors = new Set([
  0x000000, 0x000500, 0x030203, 0x18295a, 0x3d3d3d, 0x555555, 0x666666, 0xffffff
]);

function extractSiroccoWeather(image, satellite) {
  const {data, width, height} = image;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const high = Math.max(r, g, b), low = Math.min(r, g, b);
      const rgb = (r << 16) | (g << 8) | b;
      if (!satellite) {
        data[i + 3] = siroccoRadarMapColors.has(rgb) ? 0 : 255;
        continue;
      }
      // The source stamp and credit are drawn over the bitmap. Credits stay in the viewer.
      const label = (y < 26 && x < 191) || (y > height - 17 && x < 195);
      const enhanced = siroccoIrColors.has(rgb);
      const cloud = high - low <= 18 && high >= 118;
      // Cloud-top enhancement colors retain their source RGB. The ordinary grey
      // cloud tops use luminance for alpha so faint clouds remain visible.
      data[i + 3] = label ? 0 : enhanced ? 245 : cloud
        ? Math.min(192, Math.round((high - 112) * 1.35)) : 0;
    }
  }
  return image;
}
