import { jsPDF } from 'jspdf';
import {
  ElevationContext,
  FloodAnalysisRecord,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  RiverMonitoringReport,
  WeatherForecastReport,
} from '../types/flood';

async function imageUrlToDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export interface ComprehensiveFloodPdfParams {
  region: FloodRegionPreset;
  prediction: FloodPredictionRecord;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  elevation: ElevationContext | null;
  analysis?: FloodAnalysisRecord | null;
  impact?: FloodImpactAssessment | null;
  aiSummary?: string | null;
}

/**
 * Generates a complete Predictive + Monitoring + Satellite Verification Flood Intelligence PDF Report.
 */
export async function generateComprehensiveFloodReportPdf(
  params: ComprehensiveFloodPdfParams
): Promise<string> {
  const { region, prediction, weather, river, elevation, analysis, impact, aiSummary } = params;
  const reportId = `DWR-${Date.now().toString(36).toUpperCase()}`;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // Header Banner
  doc.setFillColor(11, 15, 14);
  doc.rect(0, 0, pageWidth, 36, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(0, 35, pageWidth, 1.4, 'F');

  doc.setTextColor(244, 247, 246);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('DOOMWATCH AI', margin, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(167, 243, 208);
  doc.text('Predict. Monitor. Protect.', margin, 19);
  doc.setTextColor(148, 163, 184);
  doc.text('PREDICTIVE FLOOD INTELLIGENCE & EARLY WARNING REPORT', margin, 26);

  doc.setTextColor(34, 211, 238);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`REPORT ID: ${reportId}`, pageWidth - margin, 12, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.setFontSize(8);
  doc.text(`HORIZON: NEXT ${prediction.horizonHours} HOURS`, pageWidth - margin, 18, { align: 'right' });
  doc.text(
    `MODE: ${prediction.mode === 'demo' ? 'DEMONSTRATION SCENARIO' : 'LIVE OPERATIONAL TELEMETRY'}`,
    pageWidth - margin,
    24,
    { align: 'right' }
  );
  doc.text(`GENERATED: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`, pageWidth - margin, 30, {
    align: 'right',
  });

  y = 44;

  // 1. Region & Prediction Executive Summary
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Region Overview & Predictive Flood Risk Summary', margin, y);
  y += 5;

  doc.setFillColor(244, 247, 246);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentWidth, 34, 'FD');

  doc.setFontSize(8.5);
  const overviewRows: Array<[string, string]> = [
    ['Selected Region', `${region.name} (${region.stateDistrict}, ${region.country}) — ${region.riverBasin}`],
    ['Coordinates', `${region.lat.toFixed(4)}° N, ${region.lon.toFixed(4)}° E`],
    [
      'Predicted Risk',
      `${prediction.riskCategory} (${prediction.riskScore}/100) · Horizon: ${prediction.horizonHours}h · Uncertainty: ${prediction.uncertaintyLabel}`,
    ],
    [
      'Prediction Model',
      `${prediction.modelLabel} · Data Completeness: ${prediction.dataCompletenessPct}% (${prediction.availableFeatureCount}/${prediction.totalFeatureCount} inputs)`,
    ],
    [
      'Benchmark Prob.',
      prediction.calibratedProbability !== null
        ? `${(prediction.calibratedProbability * 100).toFixed(1)}% (compact 16-event reference calibration — not operational forecast probability)`
        : 'Not displayed (Rule-based screening score only)',
    ],
  ];
  let my = y + 5.5;
  for (const [k, v] of overviewRows) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text(`${k}:`, margin + 3, my);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(v, contentWidth - 40)[0], margin + 36, my);
    my += 6;
  }
  y += 40;

  // 2. Live Weather, River Discharge & Terrain Telemetry
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Meteorological, Hydrological & Terrain Conditions', margin, y);
  y += 5;

  const boxW = (contentWidth - 6) / 4;
  const teleCards = [
    {
      label: 'FORECAST RAIN (24H)',
      val: weather ? `${weather.forecastRainfall.next24hMm.toFixed(1)} mm` : 'Unavailable',
      sub: weather ? `72h: ${weather.forecastRainfall.next72hMm.toFixed(1)} mm` : 'Open-Meteo',
    },
    {
      label: 'OBSERVED RAIN (7D)',
      val: weather ? `${weather.observedRainfall.last7dMm.toFixed(1)} mm` : 'Unavailable',
      sub: weather ? `24h: ${weather.observedRainfall.last24hMm.toFixed(1)} mm` : 'Antecedent',
    },
    {
      label: 'GLOFAS RIVER FLOW',
      val:
        river?.glofas.currentDischargeM3s != null
          ? `${river.glofas.currentDischargeM3s.toFixed(0)} m³/s`
          : 'Unavailable',
      sub: river?.glofas.trend ? `Trend: ${river.glofas.trend}` : 'Copernicus GloFAS',
    },
    {
      label: 'TERRAIN ELEV / SLOPE',
      val: elevation?.elevationMeters != null ? `${elevation.elevationMeters.toFixed(1)} m` : 'Unavailable',
      sub: elevation?.slopePercent != null ? `Slope ${elevation.slopePercent.toFixed(2)}%` : 'Copernicus DEM',
    },
  ];

  teleCards.forEach((k, idx) => {
    const bx = margin + idx * (boxW + 2);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(bx, y, boxW, 20, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, bx + 2.5, y + 5.5);
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(k.val, bx + 2.5, y + 12.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(k.sub, bx + 2.5, y + 17.5);
  });
  y += 26;

  // Manual river gauges summary if present
  if (river && river.manualGauges.length > 0) {
    const g = river.manualGauges[0];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `Latest Authorized River Gauge: ${g.riverName} at ${g.gaugeLocation} — ${g.currentLevelMeters} m (Warning: ${
        g.warningThresholdMeters ?? 'N/A'
      } m, Danger: ${g.dangerThresholdMeters ?? 'N/A'} m · Source: ${g.sourceOrigin}).`,
      margin,
      y
    );
    y += 6;
  }

  // 3. 11 Predictive Risk Factors Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Predictive Risk Feature Contributions (11 Factors)', margin, y);
  y += 5;

  doc.setFillColor(15, 23, 20);
  doc.rect(margin, y, contentWidth, 6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('Environmental Factor', margin + 2, y + 4.2);
  doc.text('Observed / Forecast Input', margin + 74, y + 4.2);
  doc.text('Sub-Score', margin + 142, y + 4.2);
  doc.text('Weighted', margin + 163, y + 4.2);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  prediction.factors.forEach((f, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, 5.8, 'F');
    }
    doc.text(f.label.slice(0, 40), margin + 2, y + 4);
    doc.text(f.observedValue.slice(0, 36), margin + 74, y + 4);
    doc.text(f.available ? `${f.score}/100` : 'N/A', margin + 142, y + 4);
    doc.text(f.available ? `+${f.weightedScore.toFixed(1)}` : '—', margin + 163, y + 4);
    y += 5.8;
  });
  y += 6;

  // Plain explanation
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(30, 41, 59);
  const expLines = doc.splitTextToSize(`Assessment Rationale: ${prediction.plainExplanation}`, contentWidth);
  doc.text(expLines, margin, y);
  y += expLines.length * 4 + 5;

  // PAGE 2: Satellite Verification (if available), Exposed Infrastructure, Recommended Actions, AI Summary & Limitations
  doc.addPage();
  y = 18;

  // 4. Satellite Verification Status (Strictly Separated)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('4. Satellite Flood Extent Verification (Independent Evidence)', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  if (analysis) {
    const satText = `Analysis ID: ${analysis.id} (${analysis.sensorSource}). Observation Dates: ${
      analysis.beforeDate || 'N/A'
    } to ${analysis.afterDate || analysis.createdAt.slice(0, 10)}. Confirmed Newly Flooded Extent: ${
      analysis.metrics.floodedAreaPct.toFixed(2)
    }% (${
      analysis.metrics.floodedAreaKm2 !== null
        ? `${analysis.metrics.floodedAreaKm2.toFixed(2)} km²`
        : 'Ungeoreferenced'
    }). Method: ${analysis.metrics.detectionMethodLabel}. Signal Confidence: ${(
      analysis.metrics.modelConfidence * 100
    ).toFixed(1)}%.`;
    const satLines = doc.splitTextToSize(satText, contentWidth);
    doc.text(satLines, margin, y);
    y += satLines.length * 4.2 + 4;
  } else {
    doc.setTextColor(71, 85, 105);
    doc.text(
      'No post-event satellite flood extent analysis has been attached yet. Pre-flood risk screening above is based on weather forecasts, river discharge, terrain, and historical susceptibility.',
      margin,
      y,
      { maxWidth: contentWidth }
    );
    y += 11;
  }

  // 5. Potentially Exposed Infrastructure (OSM)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('5. OpenStreetMap Infrastructure Exposure & Field Verification Targets', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(30, 41, 59);
  const effImpact = analysis?.impact || impact || null;
  if (effImpact) {
    const impLabel =
      effImpact.exposureType === 'predicted_exposure'
        ? 'PREDICTED PRE-FLOOD EXPOSURE'
        : 'OBSERVED SATELLITE FLOOD IMPACT';
    const impText = `[${impLabel}] Source: ${effImpact.dataSource}. Mapped features intersecting polygon: ${effImpact.counts.settlementsIntersecting} settlements, ${effImpact.counts.buildingsIntersecting} buildings, ${effImpact.counts.roadsIntersecting} roads, ${effImpact.counts.bridgesIntersecting} bridges, ${effImpact.counts.hospitalsIntersecting} hospitals, and ${effImpact.counts.schoolsIntersecting} schools. Candidate shelters outside zone: ${effImpact.counts.sheltersAvailable}.`;
    const lines = doc.splitTextToSize(impText, contentWidth);
    doc.text(lines, margin, y);
    y += lines.length * 4.2 + 2;
    const popLines = doc.splitTextToSize(
      `Population & Damage Policy: ${effImpact.exposedPopulationNote} Verified structural damage always requires ground confirmation.`,
      contentWidth
    );
    doc.setFontSize(7.7);
    doc.setTextColor(100, 116, 139);
    doc.text(popLines, margin, y);
    y += popLines.length * 3.8 + 5;
  } else {
    doc.setTextColor(71, 85, 105);
    doc.text(
      'OpenStreetMap exposure intersection not yet queried for this region. Run Impact Assessment to list exposed settlements and road crossings.',
      margin,
      y,
      { maxWidth: contentWidth }
    );
    y += 10;
  }

  // 6. Recommended Preparedness Actions
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('6. Suggested Preparedness & Emergency Response Actions', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(16, 100, 70);
  prediction.suggestedPreparednessActions.forEach((act) => {
    const aLines = doc.splitTextToSize(`• ${act}`, contentWidth);
    doc.text(aLines, margin, y);
    y += aLines.length * 4.2 + 1;
  });
  y += 4;

  // 7. Grounded AI Summary (if present)
  if (aiSummary && y < pageHeight - 75) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('7. Grounded AI Flood Intelligence Briefing', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    const aiLines = doc.splitTextToSize(aiSummary.slice(0, 1400), contentWidth);
    const maxLines = Math.min(aiLines.length, Math.floor((pageHeight - y - 45) / 3.9));
    doc.text(aiLines.slice(0, maxLines), margin, y);
    y += maxLines * 3.9 + 5;
  }

  // 8. Model Validation, Data Sources & Scientific Limitations
  if (y < pageHeight - 36) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('8. Data Sources, Validation & Scientific Limitations', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(71, 85, 105);
    const valLine = `Validation (${prediction.validationMetrics.validationMethod}, n=${prediction.validationMetrics.sampleCount}): Accuracy ${prediction.validationMetrics.accuracyPct.toFixed(
      1
    )}%, Precision ${prediction.validationMetrics.precisionPct.toFixed(
      1
    )}%, Recall ${prediction.validationMetrics.recallPct.toFixed(1)}%, F1 ${prediction.validationMetrics.f1Score.toFixed(
      2
    )}. ${prediction.validationMetrics.calibrationWarning}`;
    const vLines = doc.splitTextToSize(valLine, contentWidth);
    doc.text(vLines, margin, y);
    y += vLines.length * 3.7 + 2;
    const srcText = `Sources: ${prediction.sourcesUsed.map((s) => `${s.name} [${s.status}]`).join(' | ')}.`;
    const sLines = doc.splitTextToSize(srcText, contentWidth);
    doc.text(sLines, margin, y);
  }

  // Footer Disclaimer
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, pageHeight - 16, pageWidth - margin, pageHeight - 16);
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'DOOMWATCH AI Decision-Support Report — Analytical intelligence only, NOT an official government flood warning or evacuation order. Human verification required.',
    margin,
    pageHeight - 10
  );

  doc.save(`DOOMWATCH_Flood_Intelligence_${region.code}_${reportId}.pdf`);
  return reportId;
}

export async function generateFloodSituationPdf(record: FloodAnalysisRecord): Promise<string> {
  const reportId = `RPT-${Date.now().toString(36).toUpperCase()}`;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // Header Banner (Dark Charcoal & Deep Forest Green)
  doc.setFillColor(11, 15, 14);
  doc.rect(0, 0, pageWidth, 35, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(0, 34, pageWidth, 1.4, 'F');

  doc.setTextColor(244, 247, 246);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('DOOMWATCH AI', margin, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(167, 243, 208);
  doc.text('Predict. Monitor. Protect.', margin, 19);
  doc.setTextColor(148, 163, 184);
  doc.text('OPERATIONAL SATELLITE FLOOD VERIFICATION & IMPACT REPORT', margin, 26);

  doc.setTextColor(34, 211, 238);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`REPORT ID: ${reportId}`, pageWidth - margin, 12, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.setFontSize(8);
  doc.text(`ANALYSIS ID: ${record.id}`, pageWidth - margin, 18, { align: 'right' });
  doc.text(
    `DATA MODE: ${record.mode === 'demo' ? 'DEMONSTRATION CASE STUDY' : 'LIVE OPERATIONAL DATA'}`,
    pageWidth - margin,
    24,
    { align: 'right' }
  );
  doc.text(`GENERATED: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`, pageWidth - margin, 30, {
    align: 'right',
  });

  y = 43;

  // Section 1: Metadata Summary
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Situation Overview & Source Attribution', margin, y);
  y += 5;

  doc.setFillColor(244, 247, 246);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentWidth, 34, 'FD');

  doc.setFontSize(8.5);
  const metaRows: Array<[string, string]> = [
    ['Selected Region', record.location.name],
    [
      'Coordinates / CRS',
      record.location.isGeoreferenced
        ? `${record.location.lat?.toFixed(4)}, ${record.location.lon?.toFixed(4)} (${record.location.crs || 'EPSG:4326'})`
        : 'Ungeoreferenced imagery (no CRS supplied)',
    ],
    ['Satellite Source', record.sensorSource],
    ['Acquisition Dates', `Pre-flood: ${record.beforeDate || 'N/A'}  |  Post-flood: ${record.afterDate || 'N/A'}`],
    ['Detection Method', record.metrics.detectionMethodLabel],
  ];
  let my = y + 5.5;
  for (const [k, v] of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text(`${k}:`, margin + 3, my);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(v, contentWidth - 42)[0], margin + 38, my);
    my += 6;
  }
  y += 40;

  // Section 2: Key Quantitative Flood Indicators
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Quantitative Flood Extent, Rainfall & Risk Indicators', margin, y);
  y += 5;

  const boxW = (contentWidth - 6) / 4;
  const kpis = [
    {
      label: 'NEWLY FLOODED',
      val: `${record.metrics.floodedAreaPct.toFixed(2)}%`,
      sub: `${record.metrics.floodedPixels.toLocaleString()} px`,
    },
    {
      label: 'AFFECTED AREA',
      val: record.metrics.floodedAreaKm2 !== null ? `${record.metrics.floodedAreaKm2.toFixed(2)} km²` : 'N/A (No CRS)',
      sub: record.metrics.resolutionMetersPerPixel ? `${record.metrics.resolutionMetersPerPixel} m/px` : 'Scale required',
    },
    {
      label: 'RAINFALL CONTEXT',
      val: record.rainfall ? `${record.rainfall.accumulatedMm.toFixed(1)} mm` : 'Not loaded',
      sub: record.rainfall ? `${record.rainfall.window} window` : 'No rainfall data',
    },
    {
      label: 'MODELLED RISK',
      val: `${record.risk.modelledPotentialRisk.level}`,
      sub: `Score ${record.risk.modelledPotentialRisk.score}/100`,
    },
  ];

  kpis.forEach((k, idx) => {
    const bx = margin + idx * (boxW + 2);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(bx, y, boxW, 20, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, bx + 2.5, y + 5.5);
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(k.val, bx + 2.5, y + 12.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(k.sub, bx + 2.5, y + 17.5);
  });
  y += 26;

  // Section 3: Visual Evidence Panels
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Satellite Before/After Comparison & Flood Extent Map', margin, y);
  y += 5;

  const [beforeData, afterData, maskData] = await Promise.all([
    imageUrlToDataUrl(record.images.beforeUrl),
    imageUrlToDataUrl(record.images.afterUrl),
    imageUrlToDataUrl(record.images.floodMaskUrl),
  ]);

  const panelW = (contentWidth - 6) / 3;
  const panelH = 42;
  const panels = [
    { label: 'A. Pre-Flood Baseline', data: beforeData },
    { label: 'B. Post-Flood Observation', data: afterData },
    { label: 'C. Detected Flood Mask', data: maskData },
  ];

  panels.forEach((p, idx) => {
    const px = margin + idx * (panelW + 3);
    doc.setFillColor(15, 23, 20);
    doc.rect(px, y, panelW, panelH, 'F');
    if (p.data) {
      const fmt = p.data.includes('image/png') ? 'PNG' : 'JPEG';
      try {
        doc.addImage(p.data, fmt, px + 0.5, y + 0.5, panelW - 1, panelH - 1);
      } catch {
        // skip invalid image
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(p.label, px, y + panelH + 4.5);
  });
  y += panelH + 9;

  // Map Legend Row
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.setFillColor(34, 211, 238);
  doc.rect(margin, y - 2.5, 3, 3, 'F');
  doc.text('Newly Detected Floodwater', margin + 4.5, y);
  doc.setFillColor(22, 68, 128);
  doc.rect(margin + 48, y - 2.5, 3, 3, 'F');
  doc.text('Permanent Water Baseline', margin + 52.5, y);
  doc.setFillColor(180, 120, 40);
  doc.rect(margin + 96, y - 2.5, 3, 3, 'F');
  doc.text('Excluded Cloud / Shadow / Urban Glint', margin + 100.5, y);
  y += 8;

  // Section 4: Geospatial Infrastructure Impact (OSM)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('4. Geospatial Infrastructure Exposure & Impact Summary', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  if (record.impact) {
    const impText = `Source: ${record.impact.dataSource}. Intersecting mapped assets: ${record.impact.counts.settlementsIntersecting} settlements, ${record.impact.counts.buildingsIntersecting} buildings, ${record.impact.counts.roadsIntersecting} road segments, ${record.impact.counts.bridgesIntersecting} bridges, ${record.impact.counts.hospitalsIntersecting} hospitals, and ${record.impact.counts.schoolsIntersecting} schools. Nearby shelters outside observed flood: ${record.impact.counts.sheltersAvailable}.`;
    const lines = doc.splitTextToSize(impText, contentWidth);
    doc.text(lines, margin, y);
    y += lines.length * 4.5 + 2;
    const popLines = doc.splitTextToSize(`Population Note: ${record.impact.exposedPopulationNote}`, contentWidth);
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(popLines, margin, y);
    y += popLines.length * 4 + 4;
  } else {
    doc.text('OpenStreetMap geospatial impact intersection was not attached to this analysis.', margin, y);
    y += 7;
  }

  // Page 2
  doc.addPage();
  y = 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('5. Transparent Flood Risk Classification Breakdown', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const riskSummary = doc.splitTextToSize(
    `Modelled Potential Risk: ${record.risk.modelledPotentialRisk.level} (${record.risk.modelledPotentialRisk.score}/100). ${record.risk.modelledPotentialRisk.explanation} Forecast Status: ${record.risk.forecastBasedRisk.statusLabel}.`,
    contentWidth
  );
  doc.text(riskSummary, margin, y);
  y += riskSummary.length * 4.5 + 3;

  doc.setFillColor(15, 23, 20);
  doc.rect(margin, y, contentWidth, 6.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text('Indicator', margin + 2, y + 4.5);
  doc.text('Observed Value', margin + 72, y + 4.5);
  doc.text('Score', margin + 135, y + 4.5);
  doc.text('Weight', margin + 155, y + 4.5);
  y += 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  record.risk.modelledPotentialRisk.factors.forEach((f, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, 6.5, 'F');
    }
    doc.text(f.label.slice(0, 38), margin + 2, y + 4.5);
    doc.text(f.observedValue.slice(0, 34), margin + 72, y + 4.5);
    doc.text(`${f.score}/100`, margin + 135, y + 4.5);
    doc.text(`${Math.round(f.weight * 100)}%`, margin + 155, y + 4.5);
    y += 6.5;
  });
  y += 7;

  if (record.aiExplanation) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('6. AI Flood Intelligence Briefing (Grounded in Analysis Data)', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(30, 41, 59);
    const aiLines = doc.splitTextToSize(record.aiExplanation.slice(0, 1800), contentWidth);
    doc.text(aiLines.slice(0, 24), margin, y);
    y += Math.min(aiLines.length, 24) * 4 + 6;
  }

  if (y < pageHeight - 60) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('7. Recommended Response Priorities & Analysis Limitations', margin, y);
    y += 5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.setTextColor(16, 120, 80);
    const prioLines = doc.splitTextToSize(`Priority: ${record.risk.responsePriority}`, contentWidth);
    doc.text(prioLines, margin, y);
    y += prioLines.length * 4.2 + 3;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    record.metrics.limitations.forEach((lim) => {
      const lLines = doc.splitTextToSize(`• ${lim}`, contentWidth);
      if (y + lLines.length * 4 < pageHeight - 20) {
        doc.text(lLines, margin, y);
        y += lLines.length * 4 + 1;
      }
    });
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(margin, pageHeight - 16, pageWidth - margin, pageHeight - 16);
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'DOOMWATCH AI Decision-Support Report — System-generated analytical product, NOT an official government emergency warning. Human expert verification required.',
    margin,
    pageHeight - 10
  );

  doc.save(`DOOMWATCH_Flood_Report_${record.id}.pdf`);
  return reportId;
}
