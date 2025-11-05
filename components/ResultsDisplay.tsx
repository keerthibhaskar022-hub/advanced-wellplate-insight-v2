import React, { useRef, useEffect, useCallback, useMemo } from 'react';
import type { WellResult, GridConfig, InhibitorData, IC50Result, WellAddress } from '../types';
import { DownloadIcon, StartOverIcon, SaveImageIcon } from './icons';


interface ResultsDisplayProps {
  results: WellResult[];
  inhibitors: InhibitorData[];
  imageUrl: string;
  gridConfig: GridConfig;
  rowCount: number;
  colCount: number;
  onReset: () => void;
}

// Helper component to render a single grid table
const ResultsGrid: React.FC<{
  title: string;
  data: (string | number)[][];
  colHeaders?: (string | number)[];
  rowHeaders?: (string | number)[];
}> = ({ title, data, colHeaders, rowHeaders }) => {
  const defaultRowHeaders = Array.from({ length: data.length }, (_, i) => String.fromCharCode(65 + i));
  const defaultColHeaders = Array.from({ length: data[0]?.length || 0 }, (_, i) => i + 1);
  const displayColHeaders = colHeaders || defaultColHeaders;
  const displayRowHeaders = rowHeaders || defaultRowHeaders;

  return (
    <div className="flex-1 flex flex-col">
       <h3 className="text-xl font-bold text-center mb-2">{title}</h3>
       <div className="overflow-x-auto rounded-lg border border-[--color-border-secondary]">
        <table className="w-full text-sm text-center text-[--color-text-muted]">
            <thead className="text-xs text-[--color-table-header-text] uppercase bg-[--color-table-header-bg]">
            <tr>
                <th scope="col" className="px-2 py-2"></th>
                {displayColHeaders.map((header, index) => <th key={index} scope="col" className="px-2 py-2 whitespace-nowrap">{header}</th>)}
            </tr>
            </thead>
            <tbody>
            {data.map((row, rowIndex) => (
                <tr key={rowIndex} className="bg-[--color-background-secondary] border-b border-[--color-border-secondary] hover:bg-[--color-table-row-hover-bg]">
                <th scope="row" className="px-2 py-2 font-medium text-[--color-text-primary] whitespace-nowrap">
                    {displayRowHeaders[rowIndex]}
                </th>
                {row.map((cell, colIndex) => (
                    <td key={colIndex} className="px-2 py-2">{cell}</td>
                ))}
                </tr>
            ))}
            </tbody>
        </table>
       </div>
    </div>
  );
};


interface CurveDataPoint {
  concentration: number;
  viability: number;
  stdErr: number;
}
interface CurveModel {
  hillSlope: number;
  intercept: number;
}
interface CurveData {
  name: string;
  data: CurveDataPoint[];
  model: CurveModel | null;
  units: string;
  color: string;
  ic50?: IC50Result | null;
  isManual?: boolean;
}

const PLOT_COLORS = ['#3B82F6', '#10B981', '#8B5CF6', '#F59E0B'];

interface DoseResponseCurveProps {
    curves: CurveData[];
    title?: string;
}

const DoseResponseCurve = React.forwardRef<SVGSVGElement, DoseResponseCurveProps>(({ curves, title }, ref) => {
  const activeCurves = curves.filter(c => c.data.length >= 2);

  const finalTitle = title || 'Dose-Response Curve';

  if (activeCurves.length === 0) {
    return (
        <div className="flex-1 flex flex-col items-center justify-center p-4 border rounded-lg border-[--color-border-secondary] bg-[--color-background-primary]">
            <h3 className="text-xl font-bold text-center mb-2">{finalTitle}</h3>
            <p className="text-[--color-text-muted]">Not enough data to draw a curve.</p>
        </div>
    );
  }

  const width = 500;
  const height = 400;
  const margin = { top: 20, right: 20, bottom: 60, left: 60 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.top;

  const allConcentrations = activeCurves.flatMap(c => c.data.map(d => d.concentration)).filter(c => c > 0);
  if (allConcentrations.length === 0) {
      return (
          <div className="flex-1 flex flex-col items-center justify-center p-4 border rounded-lg border-[--color-border-secondary] bg-[--color-background-primary]">
              <h3 className="text-xl font-bold text-center mb-2">{finalTitle}</h3>
              <p className="text-[--color-text-muted]">No concentration data available to plot.</p>
          </div>
      );
  }
  const xMin = Math.min(...allConcentrations);
  const xMax = Math.max(...allConcentrations);

  const logXMin = Math.log10(xMin);
  const logXMax = Math.log10(xMax);
  const xRange = logXMax - logXMin;

  const xScale = (x: number): number => {
      if (x <= 0) return 0;
      if (xRange === 0) return innerWidth / 2;
      return ((Math.log10(x) - logXMin) / xRange) * innerWidth;
  };
  const yScale = (y: number): number => innerHeight - (y / 100) * innerHeight;

  const powerOfTen = Math.floor(Math.log10(xMin));
  let currentTick = Math.pow(10, powerOfTen);
  if(currentTick < xMin * 0.9) currentTick *= 10;
  const xTicks = [];
  while (currentTick <= xMax * 1.1) {
      xTicks.push(currentTick);
      currentTick *= 10;
  }
  if (xTicks.length < 2) {
    xTicks.unshift(xMin);
    if(xMax !== xMin) xTicks.push(xMax);
  }

  const yTicks = [0, 25, 50, 75, 100];
  const unitsString = [...new Set(activeCurves.map(c => c.units).filter(Boolean))].join(', ');
  
  const formatTickLabel = (tick: number): string => {
    if (tick === 0) return "0";
    if (tick > 0 && tick < 1) {
        // Use toFixed for small decimal values to ensure they are not cut off or shown in scientific notation.
        const precision = Math.max(0, -Math.floor(Math.log10(tick))) + 1;
        return tick.toFixed(precision);
    }
    // For larger numbers, use toLocaleString which is good at handling formatting without scientific notation.
    return tick.toLocaleString('en-US', {
        useGrouping: false, // No commas for thousands
        maximumFractionDigits: 1 // Limit decimals for clarity
    });
  };

  return (
    <div className="flex-1 flex flex-col">
      <h3 className="text-xl font-bold text-center mb-2">{finalTitle}</h3>
      <div className="p-4 border rounded-lg border-[--color-border-secondary] bg-[--color-background-primary] flex flex-col justify-center items-center">
        <svg ref={ref} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="text-[--color-text-primary]">
          <g transform={`translate(${margin.left},${margin.top})`}>
            {/* Axes and Grid Lines */}
            <line x1="0" y1={innerHeight} x2={innerWidth} y2={innerHeight} stroke="currentColor" strokeOpacity="0.3" />
            <line x1="0" y1="0" x2="0" y2={innerHeight} stroke="currentColor" strokeOpacity="0.3" />
            
            {/* Ticks */}
            {yTicks.map(tick => (
                <g key={`y-tick-${tick}`} transform={`translate(0, ${yScale(tick)})`}>
                    <line x1="-5" x2={innerWidth} stroke="currentColor" strokeOpacity="0.1" />
                    <text x="-10" dy=".32em" textAnchor="end" fontSize="12">{tick}</text>
                </g>
            ))}
            {xTicks.map(tick => (
                 <g key={`x-tick-${tick}`} transform={`translate(${xScale(tick)}, ${innerHeight})`}>
                    <line y2="5" stroke="currentColor" strokeOpacity="0.3" />
                    <text y="20" textAnchor="middle" fontSize="12">{formatTickLabel(tick)}</text>
                </g>
            ))}
            
            {/* Axis Labels */}
            <text transform={`translate(${innerWidth / 2}, ${innerHeight + 45})`} textAnchor="middle" fontSize="14" fontWeight="bold">Concentration ({unitsString})</text>
            <text transform={`rotate(-90)`} x={-innerHeight / 2} y={-45} textAnchor="middle" fontSize="14" fontWeight="bold">Cell Viability (%)</text>

            {/* IC50 Line at 50% */}
            <line x1="0" y1={yScale(50)} x2={innerWidth} y2={yScale(50)} stroke="red" strokeDasharray="4" strokeOpacity="0.5" />
            <text x={-10} y={yScale(50)} textAnchor="end" dy=".32em" fill="red" fontSize="12">50</text>
            
            {/* Data lines and points */}
            {activeCurves.map(curve => (
              <g key={curve.name}>
                {curve.model && (
                  <path d={(() => {
                      const points = [];
                      const numSteps = 100;
                      for (let i = 0; i <= numSteps; i++) {
                          const ratio = i / numSteps;
                          const logConc = logXMin + xRange * ratio;
                          const conc = Math.pow(10, logConc);
                          const logit = curve.model.intercept + curve.model.hillSlope * logConc;
                          const viability = 100 / (1 + Math.exp(-logit));
                          if (!isNaN(viability)) {
                              points.push(`${xScale(conc)},${yScale(viability)}`);
                          }
                      }
                      return `M ${points.join(' L ')}`;
                  })()} 
                  fill="none" 
                  stroke={curve.color} 
                  strokeWidth="2" 
                  strokeOpacity="0.75"
                  strokeDasharray={curve.isManual ? '5,5' : 'none'}
                  />
                )}
                
                {curve.ic50 && curve.ic50.value > 0 && xScale(curve.ic50.value) >= 0 && xScale(curve.ic50.value) <= innerWidth && (
                  <g className="pointer-events-none">
                    <line
                      x1={xScale(curve.ic50.value)}
                      y1={innerHeight}
                      x2={xScale(curve.ic50.value)}
                      y2={yScale(50)}
                      stroke={curve.color}
                      strokeWidth="1.5"
                      strokeDasharray="4,3"
                      strokeOpacity="0.9"
                    />
                     <circle 
                      cx={xScale(curve.ic50.value)} 
                      cy={yScale(50)} 
                      r="4" 
                      fill="none" 
                      stroke={curve.color} 
                      strokeWidth="2"
                    />
                     <text
                      x={xScale(curve.ic50.value)}
                      y={yScale(50) - 10}
                      textAnchor="middle"
                      fontSize="11"
                      fill={curve.color}
                      fontWeight="bold"
                      style={{textShadow: `0px 0px 4px var(--color-background-secondary)`}}
                    >
                      IC50
                    </text>
                  </g>
                )}

                {curve.data.map((d, i) => {
                    if (d.concentration <= 0) return null;
                    const cx = xScale(d.concentration);
                    const cy = yScale(d.viability);
                    const errorTop = yScale(d.viability + d.stdErr);
                    const errorBottom = yScale(d.viability - d.stdErr);
                    return (
                        <g key={`p-${i}`} className="pointer-events-none">
                            <line x1={cx} y1={errorTop} x2={cx} y2={errorBottom} stroke={curve.color} strokeWidth="1.5" />
                            <line x1={cx - 3} y1={errorTop} x2={cx + 3} y2={errorTop} stroke={curve.color} strokeWidth="1.5" />
                            <line x1={cx - 3} y1={errorBottom} x2={cx + 3} y2={errorBottom} stroke={curve.color} strokeWidth="1.5" />
                            {curve.isManual ? (
                                <rect x={cx - 3.5} y={cy - 3.5} width="7" height="7" fill="var(--color-background-primary)" stroke={curve.color} strokeWidth="1.5" />
                            ) : (
                                <circle cx={cx} cy={cy} r="4" fill={curve.color} />
                            )}
                        </g>
                    );
                })}
              </g>
            ))}
          </g>
        </svg>
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 mt-4 text-sm w-full">
            {activeCurves.map(curve => (
                <div key={curve.name} className="flex items-center">
                    <div className="w-4 h-4 rounded-full mr-2" style={{ backgroundColor: curve.color }}></div>
                    <span className="font-semibold">{curve.name}</span>
                </div>
            ))}
        </div>
      </div>
    </div>
  );
});
DoseResponseCurve.displayName = 'DoseResponseCurve';


export const ResultsDisplay: React.FC<ResultsDisplayProps> = ({ results, inhibitors, imageUrl, gridConfig, rowCount, colCount, onReset }) => {
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const graphRef = useRef<SVGSVGElement>(null);
  
  const radius = useMemo(() => {
    // This factor must match the one in wellPlateProcessor.ts for consistency.
    const WELL_RADIUS_FACTOR = 0.30;
    if (!gridConfig) return 0;
    const u_mag = Math.hypot(gridConfig.u.x, gridConfig.u.y);
    const v_mag = Math.hypot(gridConfig.v.x, gridConfig.v.y);
    return Math.min(u_mag, v_mag) * WELL_RADIUS_FACTOR;
  }, [gridConfig]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = image.offsetWidth;
    canvas.height = image.offsetHeight;
    const scaleX = image.naturalWidth / image.offsetWidth;
    const scaleY = image.naturalHeight / image.offsetHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    results.forEach(well => {
      const { center, avgColor, viability } = well;
      const displayX = center.x / scaleX;
      const displayY = center.y / scaleY;
      const displayRadius = radius / scaleX;
      const brightness = (avgColor.r * 299 + avgColor.g * 587 + avgColor.b * 114) / 1000;
      ctx.fillStyle = brightness > 128 ? 'black' : 'white';
      ctx.beginPath();
      ctx.arc(displayX, displayY, displayRadius, 0, 2 * Math.PI);
      const viabilityColor = `hsl(${(viability / 100) * 120}, 100%, 50%)`;
      ctx.strokeStyle = viabilityColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      const fontSize = Math.max(8, Math.floor(displayRadius / 1.5));
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(viability.toFixed(0), displayX, displayY);
    });
  }, [results, radius]);

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    const handleResize = () => draw();
    if (image.complete) draw();
    else image.addEventListener('load', draw);
    window.addEventListener('resize', handleResize);
    return () => {
      if (image) image.removeEventListener('load', draw);
      window.removeEventListener('resize', handleResize);
    };
  }, [draw]);

  const viabilityData = useMemo(() => {
    const grid: number[][] = Array(rowCount).fill(0).map(() => Array(colCount).fill(NaN));
    results.forEach(r => {
        if (r.row < rowCount && r.col < colCount) {
            grid[r.row][r.col] = r.viability;
        }
    });
    return grid;
  }, [results, rowCount, colCount]);
  
  const graphTitle = useMemo(() => {
    const baseNames = [...new Set(inhibitors.map(i => i.name.replace(' (Manual Data)', '').trim()).filter(Boolean))];
    if (baseNames.length === 1 && baseNames[0]) {
      return `Dose-Response Curve for ${baseNames[0]}`;
    }
    return 'Dose-Response Curve';
  }, [inhibitors]);

  const curveData = useMemo((): CurveData[] => {
    return inhibitors
      .filter(inh => inh.name.trim() !== '')
      .map((inhibitor, index) => {
        const isManualData = inhibitor.name.includes('(Manual Data)');
        
        const dataPoints = inhibitor.stats
          .filter(s => s.concentration > 0 && (isManualData || s.replicateCount > 0))
          .map(s => ({
            concentration: s.concentration,
            viability: s.avgViability,
            stdErr: s.stdErr,
          }));

        const model = (inhibitor.ic50 && typeof inhibitor.ic50.hillSlope === 'number' && typeof inhibitor.ic50.intercept === 'number')
          ? { hillSlope: inhibitor.ic50.hillSlope, intercept: inhibitor.ic50.intercept }
          : null;
          
        const displayName = isManualData 
            ? `${inhibitor.name.replace(' (Manual Data)', '')} (Lab Data)`
            : inhibitor.name;

        return {
          name: displayName,
          data: dataPoints,
          model: model,
          units: inhibitor.concentrationUnits,
          color: PLOT_COLORS[index % PLOT_COLORS.length],
          ic50: inhibitor.ic50,
          isManual: isManualData,
        };
      });
  }, [inhibitors]);

  const handleDownloadCSV = () => {
    let csvContent = "data:text/csv;charset=utf-8,";
    csvContent += "IC50 Summary\n";
    csvContent += "Inhibitor Name,IC50,Units,R-Squared,95% CI Lower,95% CI Upper\n";
    inhibitors.forEach(inh => {
        const isManualData = inh.name.includes('(Manual Data)');
        const displayName = isManualData
          ? inh.name.replace(' (Manual Data)', ' (Lab Data)')
          : inh.name;
        const ic50 = inh.ic50?.value.toFixed(3) ?? 'N/A';
        const r2 = inh.ic50?.rSquared.toFixed(4) ?? 'N/A';
        const ci_lower = inh.ic50?.confidenceInterval?.[0].toFixed(3) ?? 'N/A';
        const ci_upper = inh.ic50?.confidenceInterval?.[1].toFixed(3) ?? 'N/A';
        csvContent += `"${displayName}",${ic50},${inh.concentrationUnits},${r2},${ci_lower},${ci_upper}\n`;
    });
    
    csvContent += "\n";
    
    csvContent += "Dose-Response Data Points\n";
    csvContent += "Inhibitor Name,Concentration,Units,Avg Viability,Std Dev,Std Err,N\n";
    inhibitors.forEach(inh => {
      const isManualData = inh.name.includes('(Manual Data)');
      const displayName = isManualData
        ? inh.name.replace(' (Manual Data)', ' (Lab Data)')
        : inh.name;
      inh.stats.forEach(s => {
        const nValue = s.replicateCount > 0 ? s.replicateCount : 'N/A';
        csvContent += `"${displayName}",${s.concentration},${inh.concentrationUnits},${s.avgViability.toFixed(3)},${s.stdDev.toFixed(3)},${s.stdErr.toFixed(3)},${nValue}\n`;
      });
    });

    csvContent += "\n";

    csvContent += "Cell Viability (%)\n";
    csvContent += `Row,${Array.from({ length: colCount }, (_, i) => `Col ${i + 1}`).join(',')}\n`;
    viabilityData.forEach((row, rowIndex) => {
        const rowLetter = String.fromCharCode(65 + rowIndex);
        const rowData = row.map(cell => isNaN(cell) ? '' : cell.toFixed(2)).join(',');
        csvContent += `${rowLetter},${rowData}\n`;
    });
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "well_plate_analysis.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSaveGraph = () => {
    const svgNode = graphRef.current;
    if (!svgNode) return;

    const clonedSvgNode = svgNode.cloneNode(true) as SVGSVGElement;

    const rootStyles = getComputedStyle(document.documentElement);
    const variables = [
        '--color-text-primary',
        '--color-background-primary',
        '--color-background-secondary',
    ];
    let cssText = ':root {\n';
    variables.forEach(v => {
        cssText += `  ${v}: ${rootStyles.getPropertyValue(v).trim()};\n`;
    });
    cssText += '}';

    const styleEl = document.createElement('style');
    styleEl.textContent = cssText;
    clonedSvgNode.insertBefore(styleEl, clonedSvgNode.firstChild);

    const svgString = new XMLSerializer().serializeToString(clonedSvgNode);
    
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'dose-response-curve.svg';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };
  
  const formatIC50 = (result: IC50Result | null | undefined): React.ReactNode => {
    if (!result) return 'N/A';
    const ciText = result.confidenceInterval 
      ? `(95% CI: ${result.confidenceInterval[0].toPrecision(3)} - ${result.confidenceInterval[1].toPrecision(3)})` 
      : '';
    return (
        <>
            <span className="text-3xl font-bold">{result.value.toPrecision(3)} {result.units}</span>
            {ciText && <div className="text-sm font-normal text-[--color-text-muted] mt-1">{ciText}</div>}
            <div className="text-sm font-normal text-[--color-text-muted]">R²: {result.rSquared.toFixed(3)}</div>
        </>
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap justify-between items-center gap-4">
        <h2 className="text-3xl font-bold">Analysis Results</h2>
        <div className="flex gap-2">
            <button onClick={handleSaveGraph} className="flex items-center gap-2 px-4 py-2 bg-[--color-button-secondary-bg] text-[--color-button-secondary-text] font-semibold rounded-lg shadow-sm hover:bg-[--color-button-secondary-hover-bg] transition-colors"><SaveImageIcon className="w-5 h-5" />Save Graph</button>
            <button onClick={handleDownloadCSV} className="flex items-center gap-2 px-4 py-2 bg-[--color-button-secondary-bg] text-[--color-button-secondary-text] font-semibold rounded-lg shadow-sm hover:bg-[--color-button-secondary-hover-bg] transition-colors"><DownloadIcon className="w-5 h-5" />Download CSV</button>
            <button onClick={onReset} className="flex items-center gap-2 px-4 py-2 bg-[--color-accent-primary] text-[--color-accent-primary-text] font-semibold rounded-lg shadow-sm hover:bg-[--color-accent-primary-hover] transition-colors"><StartOverIcon className="w-5 h-5" />Start Over</button>
        </div>
      </div>
      
      <div className="space-y-4">
        <h3 className="text-2xl font-bold text-center">IC50 Summary</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* FIX: Defined isManualData inside the map function scope. */}
          {inhibitors.filter(inh => inh.name.trim() !== '').map((inhibitor, index) => {
            const isManualData = inhibitor.name.includes('(Manual Data)');
            return (
              <div key={index} className="p-4 rounded-lg border border-[--color-border-secondary] bg-[--color-background-tertiary] shadow-md text-center">
                <h4 className="text-lg font-semibold" style={{ color: PLOT_COLORS[index % PLOT_COLORS.length] }}>
                  {isManualData ? `${inhibitor.name.replace(' (Manual Data)', '')} (Lab Data)` : inhibitor.name}
                </h4>
                <div className="my-2">{formatIC50(inhibitor.ic50)}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        <div className="flex-1 flex flex-col items-center">
          <h3 className="text-xl font-bold text-center mb-2">Processed Plate</h3>
          <div className="relative inline-block border rounded-lg overflow-hidden shadow-md min-w-[200px] min-h-[150px]">
            {imageUrl ? (
                <>
                    <img ref={imageRef} src={imageUrl} alt="Processed Plate" className="max-w-full max-h-[60vh] block" />
                    <canvas ref={canvasRef} className="absolute top-0 left-0 w-full h-full pointer-events-none"></canvas>
                </>
            ) : (
                <div className="w-full h-full flex items-center justify-center bg-[--color-background-tertiary]">
                    <p className="text-[--color-text-muted]">Processed image not available.</p>
                </div>
            )}
          </div>
        </div>
        <DoseResponseCurve curves={curveData} ref={graphRef} title={graphTitle} />
      </div>

      <div className="space-y-8 pt-8">
        <h3 className="text-2xl font-bold text-center">Cell Viability Data (%)</h3>
        <div className="flex flex-col items-center">
            <ResultsGrid
              title="Full Plate Viability"
              data={viabilityData.map(row => row.map(cell => isNaN(cell) ? '-' : cell.toFixed(1)))}
            />
        </div>
      </div>
    </div>
  );
};