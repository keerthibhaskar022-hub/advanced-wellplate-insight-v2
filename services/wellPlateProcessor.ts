import type { Point, WellResult, RGB, GridConfig, InhibitorData, IC50Result, WellAddress, ConcentrationStats, ManualLabDataPoint } from '../types';

// Further reduced radius factor for more conservative sampling, avoiding edges and glare spots near edges.
const WELL_RADIUS_FACTOR = 0.30; 

interface Lab { l: number; a: number; b: number; }

export interface AnalysisResult {
  wellResults: WellResult[];
  inhibitorsWithResults: InhibitorData[];
}


/**
 * Converts an RGB color value to the perceptually uniform CIE L*a*b* color space.
 * This is the standard for accurate color difference measurement.
 * The conversion is a two-step process: RGB -> XYZ -> L*a*b*.
 */
function rgbToLab(rgb: RGB): Lab {
    // Step 1: sRGB to linear RGB
    let r = rgb.r / 255;
    let g = rgb.g / 255;
    let b = rgb.b / 255;

    r = (r > 0.04045) ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
    g = (g > 0.04045) ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
    b = (b > 0.04045) ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;
    
    // Step 2: Linear RGB to XYZ (using D65 illuminant reference)
    const x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
    const y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
    const z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041;
    
    // Step 3: XYZ to L*a*b*
    let varX = x / 0.95047; // Observer= 2°, Illuminant= D65
    let varY = y / 1.00000;
    let varZ = z / 1.08883;

    const f = (t: number) => (t > 0.008856) ? Math.pow(t, 1 / 3) : (7.787 * t) + (16 / 116);

    varX = f(varX);
    varY = f(varY);
    varZ = f(varZ);

    const l = (116 * varY) - 16;
    const a = 500 * (varX - varY);
    const b_lab = 200 * (varY - varZ);
    
    return { l: l, a: a, b: b_lab };
}

/**
 * Converts a CIE L*a*b* color value back to sRGB.
 * This is the reverse of the rgbToLab conversion.
 */
function labToRgb(lab: Lab): RGB {
    let y = (lab.l + 16) / 116;
    let x = lab.a / 500 + y;
    let z = y - lab.b / 200;

    const f_inv = (t: number) => (t > 0.206897) ? Math.pow(t, 3) : (t - 16 / 116) / 7.787;

    x = f_inv(x) * 0.95047;
    y = f_inv(y) * 1.00000;
    z = f_inv(z) * 1.08883;
    
    // XYZ to linear RGB (D65 illuminant)
    let r = x *  3.2404542 + y * -1.5371385 + z * -0.4985314;
    let g = x * -0.9692660 + y *  1.8760108 + z *  0.0415560;
    let b = x *  0.0556434 + y * -0.2040259 + z *  1.0572252;
    
    // Linear RGB to sRGB
    const toSrgb = (c: number) => (c > 0.0031308) ? (1.055 * Math.pow(c, 1 / 2.4) - 0.055) : (12.92 * c);
    
    r = toSrgb(r);
    g = toSrgb(g);
    b = toSrgb(b);

    // Clamp and scale to 0-255
    const clamp = (val: number) => Math.max(0, Math.min(255, Math.round(val * 255)));

    return { r: clamp(r), g: clamp(g), b: clamp(b) };
}

function getPixelData(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): RGB[] {
  radius = Math.max(1, Math.round(radius));
  const pixels: RGB[] = [];
  try {
    const imageData = ctx.getImageData(Math.round(x - radius), Math.round(y - radius), radius * 2, radius * 2);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      const px = (i / 4) % (radius * 2);
      const py = Math.floor((i / 4) / (radius * 2));
      const dist = Math.sqrt(Math.pow(px - radius, 2) + Math.pow(py - radius, 2));
      if (dist <= radius) {
        pixels.push({ r: data[i], g: data[i + 1], b: data[i + 2] });
      }
    }
  } catch (e) {
    console.error("Error getting pixel data for well at", {x, y, radius}, e);
  }
  return pixels;
}

/**
 * Calculates a robust representative color by find the median color in the CIELAB space.
 * This method is highly resistant to outliers like glare and shadows.
 */
function getRobustAverageColor(pixels: RGB[]): RGB {
    if (pixels.length === 0) return { r: 0, g: 0, b: 0 };
    if (pixels.length === 1) return pixels[0];
    const labPixels = pixels.map(rgbToLab);
    const l_values = labPixels.map(p => p.l).sort((a, b) => a - b);
    const a_values = labPixels.map(p => p.a).sort((a, b) => a - b);
    const b_values = labPixels.map(p => p.b).sort((a, b) => a - b);
    const mid = Math.floor(l_values.length / 2);
    const medianL = l_values.length % 2 === 0 ? (l_values[mid - 1] + l_values[mid]) / 2 : l_values[mid];
    const medianA = a_values.length % 2 === 0 ? (a_values[mid - 1] + a_values[mid]) / 2 : a_values[mid];
    const medianB = b_values.length % 2 === 0 ? (b_values[mid - 1] + b_values[mid]) / 2 : b_values[mid];
    return labToRgb({ l: medianL, a: medianA, b: medianB });
}

function calculateStats(values: number[]): { avg: number; stdDev: number; stdErr: number; count: number } {
  const count = values.length;
  if (count === 0) return { avg: 0, stdDev: 0, stdErr: 0, count: 0 };

  const avg = values.reduce((sum, v) => sum + v, 0) / count;
  const stdDev = count > 1 ? Math.sqrt(values.reduce((sum, v) => sum + Math.pow(v - avg, 2), 0) / (count - 1)) : 0;
  const stdErr = count > 1 ? stdDev / Math.sqrt(count) : 0;

  return { avg, stdDev, stdErr, count };
}

function linearRegression(points: { x: number; y: number }[]): { slope: number; intercept: number; rSquared: number } | null {
  const n = points.length;
  if (n < 2) return null;

  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0, sumY2 = 0;
  for (const p of points) {
    sumX += p.x;
    sumY += p.y;
    sumXY += p.x * p.y;
    sumX2 += p.x * p.x;
    sumY2 += p.y * p.y;
  }

  const denominator = (n * sumX2 - sumX * sumX);
  if (Math.abs(denominator) < 1e-9) return null;

  const slope = (n * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / n;
  
  const rNumerator = (n * sumXY - sumX * sumY);
  const rDenominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));
  if (Math.abs(rDenominator) < 1e-9) return { slope, intercept, rSquared: 1 };
  
  const r = rNumerator / rDenominator;
  const rSquared = r * r;

  return { slope, intercept, rSquared };
}


function _calculateIC50FromAvgData(
  dataPoints: { concentration: number; viability: number }[]
): { ic50: number; rSquared: number; hillSlope: number; intercept: number; } | null {
  const transformedPoints = dataPoints
    .filter(p => p.concentration > 0 && p.viability > 0 && p.viability < 100)
    .map(p => {
      const viabilityFraction = Math.max(0.001, Math.min(0.999, p.viability / 100));
      return {
        x: Math.log10(p.concentration),
        y: Math.log(viabilityFraction / (1 - viabilityFraction)) // logit
      };
    });

  if (transformedPoints.length < 2) return null;

  const regressionResult = linearRegression(transformedPoints);
  if (!regressionResult || !isFinite(regressionResult.slope) || !isFinite(regressionResult.intercept)) return null;

  const { slope: hillSlope, intercept, rSquared } = regressionResult;
  if (hillSlope >= 0) return null;

  const log10IC50 = -intercept / hillSlope;
  const ic50 = Math.pow(10, log10IC50);

  if (isNaN(ic50) || !isFinite(ic50)) return null;

  return { ic50, rSquared, hillSlope, intercept };
}

function calculateIC50(
  inhibitor: InhibitorData,
  stats: ConcentrationStats[]
): IC50Result | null {
  const BOOTSTRAP_ITERATIONS = 200;
  
  const concentrationData = stats.filter(s => s.concentration > 0);
  if (concentrationData.length < 2) return null;

  const avgDataPoints = concentrationData.map(s => ({
    concentration: s.concentration,
    viability: s.avgViability,
  }));
  
  const primaryResult = _calculateIC50FromAvgData(avgDataPoints);
  if (!primaryResult) return null;

  const canBootstrap = concentrationData.some(s => s.replicateCount > 1 && s.replicateViabilities.length > 1);

  if (!canBootstrap) {
    return {
      value: primaryResult.ic50,
      units: inhibitor.concentrationUnits,
      rSquared: primaryResult.rSquared,
      hillSlope: primaryResult.hillSlope,
      intercept: primaryResult.intercept,
      confidenceInterval: undefined,
    };
  }

  const ic50Estimates: number[] = [];
  for (let i = 0; i < BOOTSTRAP_ITERATIONS; i++) {
    const resampledAvgPoints = concentrationData.map(s => {
      // If there are not enough replicates, we can't resample, so just use the average
      if (s.replicateCount <= 1 || s.replicateViabilities.length <= 1) {
          return { concentration: s.concentration, viability: s.avgViability };
      }
      const resampledViabilities: number[] = [];
      for (let j = 0; j < s.replicateCount; j++) {
        const randomIndex = Math.floor(Math.random() * s.replicateCount);
        resampledViabilities.push(s.replicateViabilities[randomIndex]);
      }
      const resampledAvg = resampledViabilities.reduce((sum, v) => sum + v, 0) / s.replicateCount;
      return { concentration: s.concentration, viability: resampledAvg };
    });

    const bootstrapFit = _calculateIC50FromAvgData(resampledAvgPoints);
    if (bootstrapFit) {
      ic50Estimates.push(bootstrapFit.ic50);
    }
  }

  if (ic50Estimates.length < BOOTSTRAP_ITERATIONS * 0.5) {
    return {
      value: primaryResult.ic50,
      units: inhibitor.concentrationUnits,
      rSquared: primaryResult.rSquared,
      hillSlope: primaryResult.hillSlope,
      intercept: primaryResult.intercept,
      confidenceInterval: undefined,
    };
  }
  
  ic50Estimates.sort((a, b) => a - b);
  const lowerBoundIndex = Math.floor(ic50Estimates.length * 0.025);
  const upperBoundIndex = Math.ceil(ic50Estimates.length * 0.975);
  const ci: [number, number] = [ic50Estimates[lowerBoundIndex], ic50Estimates[upperBoundIndex]];
  
  return {
    value: primaryResult.ic50,
    units: inhibitor.concentrationUnits,
    rSquared: primaryResult.rSquared,
    confidenceInterval: ci,
    hillSlope: primaryResult.hillSlope,
    intercept: primaryResult.intercept,
  };
}


export async function processWellPlate(
  imageUrl: string,
  gridConfig: GridConfig,
  rowCount: number,
  colCount: number,
  inhibitors: InhibitorData[],
  manualLabData: ManualLabDataPoint[] | null
): Promise<AnalysisResult> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "Anonymous";
    image.src = imageUrl;
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return reject(new Error('Could not get canvas context'));
      ctx.drawImage(image, 0, 0);
      
      const { origin, u, v } = gridConfig;
      const u_mag = Math.hypot(u.x, u.y);
      const v_mag = Math.hypot(v.x, v.y);
      const radius = Math.min(u_mag, v_mag) * WELL_RADIUS_FACTOR;
      if (radius === 0 || !isFinite(radius)) {
        return reject(new Error('Could not determine a valid well radius. Check grid selection and dimensions.'));
      }

      const getWellCenter = (well: WellAddress): Point => ({
        x: origin.x + well.col * u.x + well.row * v.x,
        y: origin.y + well.col * u.y + well.row * v.y,
      });

      const colorCache = new Map<string, RGB>();
      const finalWellResults = new Map<string, WellResult>();
      const inhibitorsWithResults: InhibitorData[] = [];

      for (const inhibitor of inhibitors) {
        if (inhibitor.positiveControlWells.length === 0 || inhibitor.negativeControlWells.length === 0) {
          console.warn(`Skipping inhibitor "${inhibitor.name}" due to missing control wells.`);
          continue;
        }

        const allRelatedWells = [
          ...inhibitor.positiveControlWells,
          ...inhibitor.negativeControlWells,
          ...Object.values(inhibitor.concentrationWellMap).flat()
        ];
        
        for (const well of allRelatedWells) {
            const key = `${well.row}-${well.col}`;
            if (!colorCache.has(key)) {
                const center = getWellCenter(well);
                const pixels = getPixelData(ctx, center.x, center.y, radius);
                const avgColor = getRobustAverageColor(pixels);
                colorCache.set(key, avgColor);
            }
        }
        
        const minColorPixels = inhibitor.negativeControlWells.map(w => colorCache.get(`${w.row}-${w.col}`)).filter((c): c is RGB => !!c);
        const maxColorPixels = inhibitor.positiveControlWells.map(w => colorCache.get(`${w.row}-${w.col}`)).filter((c): c is RGB => !!c);
        
        if (minColorPixels.length === 0 || maxColorPixels.length === 0) {
            console.warn(`Could not sample reference colors for inhibitor "${inhibitor.name}".`);
            continue;
        }

        const minRefRgb = getRobustAverageColor(minColorPixels);
        const maxRefRgb = getRobustAverageColor(maxColorPixels);
        const labMin = rgbToLab(minRefRgb);
        const labMax = rgbToLab(maxRefRgb);
        const gradientVector = { l: labMax.l - labMin.l, a: labMax.a - labMin.a, b: labMax.b - labMin.b };
        const gradientMagSq = Math.pow(gradientVector.l, 2) + Math.pow(gradientVector.a, 2) + Math.pow(gradientVector.b, 2);

        const inhibitorWellResults = new Map<string, WellResult>();

        for (const well of allRelatedWells) {
          const key = `${well.row}-${well.col}`;
          const avgColor = colorCache.get(key);
          if (!avgColor) continue;

          let viabilityFraction = 0;
          if (gradientMagSq > 1e-6) {
              const labWell = rgbToLab(avgColor);
              const wellVector = { l: labWell.l - labMin.l, a: labWell.a - labMin.a, b: labWell.b - labMin.b };
              const dotProduct = (wellVector.l * gradientVector.l) + (wellVector.a * gradientVector.a) + (wellVector.b * gradientVector.b);
              viabilityFraction = Math.max(0, Math.min(1, dotProduct / gradientMagSq));
          }

          const wellResult: WellResult = {
              id: `${String.fromCharCode(65 + well.row)}${well.col + 1}`,
              row: well.row, col: well.col, center: getWellCenter(well), avgColor,
              intensity: viabilityFraction, 
              viability: viabilityFraction * 100
          };
          inhibitorWellResults.set(key, wellResult);

          if (!finalWellResults.has(key)) {
              finalWellResults.set(key, wellResult);
          }
        }
        
        const stats: ConcentrationStats[] = Object.entries(inhibitor.concentrationWellMap)
            .map(([concStr, wells]) => {
                const concentration = parseFloat(concStr);
                if (isNaN(concentration)) return null;

                const replicateViabilities = wells
                    .map(w => inhibitorWellResults.get(`${w.row}-${w.col}`)?.viability)
                    .filter((v): v is number => typeof v === 'number');
                
                const { avg, stdDev, stdErr, count } = calculateStats(replicateViabilities);

                return {
                    concentration,
                    replicateViabilities,
                    avgViability: avg,
                    stdDev,
                    stdErr,
                    replicateCount: count,
                };
            })
            .filter((s): s is ConcentrationStats => s !== null)
            .sort((a,b) => a.concentration - b.concentration);
          
        const inhibitorWithStats: InhibitorData = {
            ...inhibitor,
            stats,
        };
        
        const ic50 = calculateIC50(inhibitorWithStats, stats);

        inhibitorsWithResults.push({
            ...inhibitorWithStats,
            ic50,
        });
      }

      if (manualLabData && manualLabData.length > 0) {
        const primaryInhibitorName = inhibitors.length > 0 ? inhibitors[0].name : 'Manual';
        const primaryInhibitorUnits = inhibitors.length > 0 ? inhibitors[0].concentrationUnits : 'nM';
        const labInhibitorName = `${primaryInhibitorName} (Manual Data)`;

        const labStats: ConcentrationStats[] = manualLabData.map(point => ({
            concentration: point.concentration,
            replicateViabilities: [],
            avgViability: point.avgViability,
            stdDev: point.stdDev,
            stdErr: point.stdDev, // Use provided stdDev for error bars
            replicateCount: 0,
        })).sort((a,b) => a.concentration - b.concentration);

        const labInhibitorBase: InhibitorData = {
            name: labInhibitorName,
            concentrationUnits: primaryInhibitorUnits,
            concentrationWellMap: {},
            stats: labStats,
            positiveControlWells: [],
            negativeControlWells: []
        };
        
        const labIC50 = calculateIC50(labInhibitorBase, labStats);

        inhibitorsWithResults.push({
            ...labInhibitorBase,
            ic50: labIC50,
        });
      }

      resolve({ wellResults: Array.from(finalWellResults.values()), inhibitorsWithResults });
    };
    image.onerror = (err) => reject(err);
  });
}