/**
 * Generates a realistic high-resolution sample portrait against red-brick
 * Saigon Notre-Dame Cathedral arches so users can test skin smoothing,
 * brick color grading, and client QR delivery immediately without a camera.
 */
export async function generateDemoPortraitBlob(variant = 0): Promise<Blob> {
  const w = 1200;
  const h = 1500;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm sky background
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.55);
  if (variant % 2 === 0) {
    sky.addColorStop(0, '#4f86b8');
    sky.addColorStop(1, '#f4d9b8');
  } else {
    sky.addColorStop(0, '#c87d55');
    sky.addColorStop(1, '#fde4bd');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Cathedral brick facade + twin spires silhouette
  ctx.fillStyle = '#9c4532';
  ctx.fillRect(80, 260, 1040, 1240);

  // Brick texture grid
  for (let y = 270; y < h; y += 26) {
    const offset = ((y / 26) % 2) * 32;
    for (let x = 80 - offset; x < 1120; x += 64) {
      const shade = ((x * 7 + y * 13) % 25) - 12;
      ctx.fillStyle = `rgb(${158 + shade}, ${68 + Math.floor(shade * 0.5)}, ${48 + Math.floor(shade * 0.3)})`;
      ctx.fillRect(x + 2, y + 2, 60, 22);
    }
  }

  // Twin spires
  ctx.fillStyle = '#8b3a28';
  ctx.beginPath();
  ctx.moveTo(160, 260);
  ctx.lineTo(250, 50);
  ctx.lineTo(340, 260);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(860, 260);
  ctx.lineTo(950, 50);
  ctx.lineTo(1040, 260);
  ctx.closePath();
  ctx.fill();

  // Arched Gothic doorway backdrop
  ctx.fillStyle = '#3b1d17';
  ctx.beginPath();
  ctx.arc(600, 620, 210, Math.PI, 0);
  ctx.lineTo(810, 1250);
  ctx.lineTo(390, 1250);
  ctx.closePath();
  ctx.fill();

  // Soft sunlit bokeh
  const sunGlow = ctx.createRadialGradient(260, 220, 30, 260, 220, 520);
  sunGlow.addColorStop(0, 'rgba(255, 232, 185, 0.55)');
  sunGlow.addColorStop(1, 'rgba(255, 210, 150, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, w, h);

  // Foreground portrait subject (natural skin tone + subtle pores to test smoothing)
  // Shoulders / ao dai white
  ctx.fillStyle = '#f3ece7';
  ctx.beginPath();
  ctx.moveTo(260, 1500);
  ctx.quadraticCurveTo(340, 1100, 600, 1080);
  ctx.quadraticCurveTo(860, 1100, 940, 1500);
  ctx.closePath();
  ctx.fill();

  // Neck
  ctx.fillStyle = '#dfa88a';
  ctx.fillRect(545, 920, 110, 190);

  // Hair back
  ctx.fillStyle = '#241816';
  ctx.beginPath();
  ctx.ellipse(600, 740, 215, 270, 0, 0, Math.PI * 2);
  ctx.fill();

  // Face with realistic skin gradient
  const skinGrad = ctx.createRadialGradient(575, 690, 30, 600, 730, 220);
  skinGrad.addColorStop(0, '#f4c6aa');
  skinGrad.addColorStop(0.65, '#e2a787');
  skinGrad.addColorStop(1, '#c88868');
  ctx.fillStyle = skinGrad;
  ctx.beginPath();
  ctx.ellipse(600, 740, 155, 200, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle skin texture / freckles so skin-smooth slider is clearly visible
  ctx.fillStyle = 'rgba(145, 82, 58, 0.22)';
  for (let i = 0; i < 65; i++) {
    const px = 490 + ((i * 37) % 220);
    const py = 660 + ((i * 53) % 160);
    ctx.beginPath();
    ctx.arc(px, py, 1.8 + (i % 2), 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft blush
  const blushL = ctx.createRadialGradient(520, 775, 4, 520, 775, 45);
  blushL.addColorStop(0, 'rgba(225, 110, 98, 0.28)');
  blushL.addColorStop(1, 'rgba(225, 110, 98, 0)');
  ctx.fillStyle = blushL;
  ctx.fillRect(460, 720, 120, 120);

  const blushR = ctx.createRadialGradient(680, 775, 4, 680, 775, 45);
  blushR.addColorStop(0, 'rgba(225, 110, 98, 0.28)');
  blushR.addColorStop(1, 'rgba(225, 110, 98, 0)');
  ctx.fillStyle = blushR;
  ctx.fillRect(620, 720, 120, 120);

  // Eyes (sharp features to verify edge-preserving skin smooth!)
  ctx.fillStyle = '#1f1310';
  ctx.beginPath();
  ctx.ellipse(535, 710, 22, 12, 0, 0, Math.PI * 2);
  ctx.ellipse(665, 710, 22, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eye catchlights
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(542, 706, 4.5, 0, Math.PI * 2);
  ctx.arc(672, 706, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = '#241816';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(500, 678);
  ctx.quadraticCurveTo(535, 666, 568, 678);
  ctx.moveTo(632, 678);
  ctx.quadraticCurveTo(665, 666, 700, 678);
  ctx.stroke();

  // Lips
  ctx.fillStyle = '#c45b58';
  ctx.beginPath();
  ctx.ellipse(600, 845, 42, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair bangs
  ctx.fillStyle = '#241816';
  ctx.beginPath();
  ctx.arc(600, 620, 165, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Demo image failed'))),
      'image/jpeg',
      0.92,
    );
  });
}
