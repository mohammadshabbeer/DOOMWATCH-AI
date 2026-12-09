import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  floodAlerts,
  floodAnalyses,
  floodExtentLayers,
  floodPredictions,
  generatedReports,
  impactAssessments,
  rainfallObservations,
  regions,
  riverGaugeObservations,
  satelliteObservations,
} from './schema.ts';
import {
  FloodAlertRecord,
  FloodAlertStatus,
  FloodAnalysisRecord,
  FloodPredictionRecord,
  FloodRegionPreset,
  GeneratedReportEntry,
  ManualRiverGaugeEntry,
} from '../types/flood.ts';

function rowToAnalysisRecord(row: typeof floodAnalyses.$inferSelect): FloodAnalysisRecord {
  const payload = (row.payloadJson || {}) as Partial<FloodAnalysisRecord>;
  return {
    ...(payload as FloodAnalysisRecord),
    id: row.id,
    title: row.title,
    mode: row.mode === 'demo' ? 'demo' : 'live',
    operatorEmail: row.operatorEmail,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    beforeDate: row.beforeDate,
    afterDate: row.afterDate,
    sensorSource: row.sensorSource,
    analysisMethod: (row.analysisMethod as FloodAnalysisRecord['analysisMethod']) || 'sar_backscatter_otsu',
    status: row.status === 'failed' ? 'failed' : 'completed',
    aiExplanation: row.aiExplanation || payload.aiExplanation || undefined,
    images: {
      ...(payload.images as FloodAnalysisRecord['images']),
      beforeUrl: row.beforeUrl,
      afterUrl: row.afterUrl,
      floodMaskUrl: row.floodMaskUrl,
      differenceUrl: row.differenceUrl,
    },
  };
}

function rowToAlertRecord(row: typeof floodAlerts.$inferSelect): FloodAlertRecord {
  return {
    id: row.id,
    analysisId: row.analysisId ?? null,
    predictionId: row.predictionId ?? null,
    triggerType:
      row.triggerType === 'predictive_early_warning'
        ? 'predictive_early_warning'
        : 'satellite_verification',
    forecastHorizon: row.forecastHorizon ?? null,
    mode: row.mode === 'demo' ? 'demo' : 'live',
    regionName: row.regionName,
    observationDate: row.observationDate,
    floodExtentKm2: row.floodExtentKm2 ?? null,
    changePercentage: row.changePercentage,
    severity: (row.severity as FloodAlertRecord['severity']) || 'MODERATE',
    evidenceSource: row.evidenceSource,
    evidenceSummary: row.evidenceSummary,
    status: (row.status as FloodAlertStatus) || 'new',
    responsePriority: row.responsePriority,
    recommendedPriorities: Array.isArray(row.recommendedPrioritiesJson)
      ? row.recommendedPrioritiesJson
      : [],
    acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    humanApprovalRequired: true,
  };
}

export async function listFloodAnalyses(userUid?: string): Promise<FloodAnalysisRecord[]> {
  try {
    const rows = await db
      .select()
      .from(floodAnalyses)
      .orderBy(desc(floodAnalyses.createdAt))
      .limit(100);

    const filtered = userUid
      ? rows.filter((r) => r.userUid === userUid || r.mode === 'demo' || !r.userUid)
      : rows.filter((r) => r.mode === 'demo');

    return filtered.map(rowToAnalysisRecord);
  } catch (error) {
    console.error('Database query failed (listFloodAnalyses):', error);
    throw new Error('Unable to load flood analyses from database.', { cause: error });
  }
}

export async function getFloodAnalysisById(id: string): Promise<FloodAnalysisRecord | null> {
  try {
    const rows = await db
      .select()
      .from(floodAnalyses)
      .where(eq(floodAnalyses.id, id))
      .limit(1);
    if (!rows.length) return null;
    return rowToAnalysisRecord(rows[0]);
  } catch (error) {
    console.error('Database query failed (getFloodAnalysisById):', error);
    throw new Error('Unable to fetch flood analysis record.', { cause: error });
  }
}

export async function saveFloodAnalysisRecord(
  record: FloodAnalysisRecord,
  userUid: string | null,
  alertToCreate: FloodAlertRecord | null
): Promise<{ analysis: FloodAnalysisRecord; alert: FloodAlertRecord | null }> {
  try {
    await db
      .insert(floodAnalyses)
      .values({
        id: record.id,
        userUid,
        operatorEmail: record.operatorEmail || 'Analyst',
        title: record.title,
        mode: record.mode,
        analysisMethod: record.analysisMethod,
        sensorSource: record.sensorSource,
        regionName: record.location.name,
        lat: record.location.lat,
        lon: record.location.lon,
        bboxJson: record.location.bbox,
        isGeoreferenced: record.location.isGeoreferenced,
        beforeDate: record.beforeDate,
        afterDate: record.afterDate,
        status: record.status,
        beforeUrl: record.images.beforeUrl,
        afterUrl: record.images.afterUrl,
        floodMaskUrl: record.images.floodMaskUrl,
        differenceUrl: record.images.differenceUrl,
        floodedAreaKm2: record.metrics.floodedAreaKm2,
        changedAreaPct: record.metrics.changedAreaPct,
        changedPixels: record.metrics.changedPixels,
        floodedPixels: record.metrics.floodedPixels,
        modelConfidence: record.metrics.modelConfidence,
        severityLevel: record.risk.severityLevel,
        riskLevel: record.risk.modelledPotentialRisk.level,
        riskScore: record.risk.modelledPotentialRisk.score,
        payloadJson: record as unknown as Record<string, unknown>,
        aiExplanation: record.aiExplanation || null,
      })
      .onConflictDoUpdate({
        target: floodAnalyses.id,
        set: {
          title: record.title,
          payloadJson: record as unknown as Record<string, unknown>,
          aiExplanation: record.aiExplanation || null,
          severityLevel: record.risk.severityLevel,
          riskLevel: record.risk.modelledPotentialRisk.level,
          riskScore: record.risk.modelledPotentialRisk.score,
        },
      });

    if (record.extentGeoJson) {
      await db.insert(floodExtentLayers).values({
        analysisId: record.id,
        layerType: 'observed_flood_extent',
        crs: record.location.crs || 'EPSG:4326',
        resolutionMeters: record.metrics.resolutionMetersPerPixel,
        areaKm2: record.metrics.floodedAreaKm2,
        geojsonJson: record.extentGeoJson as unknown as Record<string, unknown>,
      });
    }

    if (record.impact) {
      await db.insert(impactAssessments).values({
        analysisId: record.id,
        regionName: record.impact.regionName,
        dataSource: record.impact.dataSource,
        buildingsCount: record.impact.counts.buildingsIntersecting,
        roadsCount: record.impact.counts.roadsIntersecting,
        bridgesCount: record.impact.counts.bridgesIntersecting,
        hospitalsCount: record.impact.counts.hospitalsIntersecting,
        schoolsCount: record.impact.counts.schoolsIntersecting,
        sheltersCount: record.impact.counts.sheltersAvailable,
        settlementsCount: record.impact.counts.settlementsIntersecting,
        affectedAreaKm2: record.impact.affectedLandAreaKm2,
        featuresJson: record.impact as unknown as Record<string, unknown>,
      });
    }

    let persistedAlert: FloodAlertRecord | null = null;
    if (alertToCreate) {
      const existing = await db
        .select()
        .from(floodAlerts)
        .where(eq(floodAlerts.analysisId, record.id))
        .limit(1);

      if (!existing.length) {
        const inserted = await db
          .insert(floodAlerts)
          .values({
            id: alertToCreate.id,
            analysisId: record.id,
            predictionId: alertToCreate.predictionId ?? null,
            triggerType: alertToCreate.triggerType || 'satellite_verification',
            forecastHorizon: alertToCreate.forecastHorizon ?? null,
            userUid,
            mode: record.mode,
            regionName: alertToCreate.regionName,
            observationDate: alertToCreate.observationDate,
            floodExtentKm2: alertToCreate.floodExtentKm2,
            changePercentage: alertToCreate.changePercentage,
            severity: alertToCreate.severity,
            evidenceSource: alertToCreate.evidenceSource,
            evidenceSummary: alertToCreate.evidenceSummary,
            status: alertToCreate.status,
            responsePriority: alertToCreate.responsePriority,
            recommendedPrioritiesJson: alertToCreate.recommendedPriorities,
          })
          .returning();
        persistedAlert = inserted.length ? rowToAlertRecord(inserted[0]) : alertToCreate;
      }
    }

    return { analysis: record, alert: persistedAlert };
  } catch (error) {
    console.error('Database write failed (saveFloodAnalysisRecord):', error);
    throw new Error('Unable to save flood analysis record.', { cause: error });
  }
}

export async function updateFloodAnalysisExplanation(
  id: string,
  aiExplanation: string,
  userUid: string
): Promise<FloodAnalysisRecord | null> {
  try {
    const existing = await db
      .select()
      .from(floodAnalyses)
      .where(eq(floodAnalyses.id, id))
      .limit(1);
    if (!existing.length) return null;
    if (existing[0].userUid && existing[0].userUid !== userUid && existing[0].mode !== 'demo') {
      throw new Error('FORBIDDEN');
    }

    const updatedPayload = {
      ...(existing[0].payloadJson as Record<string, unknown>),
      aiExplanation,
    };

    const updated = await db
      .update(floodAnalyses)
      .set({
        aiExplanation,
        payloadJson: updatedPayload,
      })
      .where(eq(floodAnalyses.id, id))
      .returning();

    return updated.length ? rowToAnalysisRecord(updated[0]) : null;
  } catch (error: any) {
    if (error?.message === 'FORBIDDEN') throw error;
    console.error('Database update failed (updateFloodAnalysisExplanation):', error);
    throw new Error('Unable to update AI explanation.', { cause: error });
  }
}

export async function deleteFloodAnalysisById(
  id: string,
  userUid: string
): Promise<{ deleted: boolean; imageUrls: string[] }> {
  try {
    const existing = await db
      .select()
      .from(floodAnalyses)
      .where(eq(floodAnalyses.id, id))
      .limit(1);

    if (!existing.length) return { deleted: false, imageUrls: [] };
    if (existing[0].userUid && existing[0].userUid !== userUid) {
      throw new Error('FORBIDDEN');
    }

    const imageUrls = [
      existing[0].beforeUrl,
      existing[0].afterUrl,
      existing[0].floodMaskUrl,
      existing[0].differenceUrl,
    ].filter(Boolean);

    await db.delete(floodAnalyses).where(eq(floodAnalyses.id, id));
    return { deleted: true, imageUrls };
  } catch (error: any) {
    if (error?.message === 'FORBIDDEN') throw error;
    console.error('Database delete failed (deleteFloodAnalysisById):', error);
    throw new Error('Unable to delete flood analysis record.', { cause: error });
  }
}

export async function listFloodAlerts(userUid?: string): Promise<FloodAlertRecord[]> {
  try {
    const rows = await db
      .select()
      .from(floodAlerts)
      .orderBy(desc(floodAlerts.createdAt))
      .limit(100);

    const filtered = userUid
      ? rows.filter((r) => r.userUid === userUid || r.mode === 'demo' || !r.userUid)
      : rows.filter((r) => r.mode === 'demo');

    return filtered.map(rowToAlertRecord);
  } catch (error) {
    console.error('Database query failed (listFloodAlerts):', error);
    throw new Error('Unable to load flood alerts.', { cause: error });
  }
}

export async function createStandaloneFloodAlert(
  alert: FloodAlertRecord,
  userUid: string
): Promise<FloodAlertRecord> {
  try {
    const inserted = await db
      .insert(floodAlerts)
      .values({
        id: alert.id,
        analysisId: alert.analysisId ?? null,
        predictionId: alert.predictionId ?? null,
        triggerType: alert.triggerType || 'predictive_early_warning',
        forecastHorizon: alert.forecastHorizon ?? null,
        userUid,
        mode: alert.mode,
        regionName: alert.regionName,
        observationDate: alert.observationDate,
        floodExtentKm2: alert.floodExtentKm2,
        changePercentage: alert.changePercentage,
        severity: alert.severity,
        evidenceSource: alert.evidenceSource,
        evidenceSummary: alert.evidenceSummary,
        status: alert.status || 'new',
        responsePriority: alert.responsePriority,
        recommendedPrioritiesJson: alert.recommendedPriorities,
      })
      .returning();
    return inserted.length ? rowToAlertRecord(inserted[0]) : alert;
  } catch (error) {
    console.error('Database write failed (createStandaloneFloodAlert):', error);
    throw new Error('Unable to create analytical flood alert.', { cause: error });
  }
}

export async function updateFloodAlertStatus(
  id: string,
  status: FloodAlertStatus,
  userUid: string
): Promise<FloodAlertRecord | null> {
  try {
    const existing = await db
      .select()
      .from(floodAlerts)
      .where(eq(floodAlerts.id, id))
      .limit(1);
    if (!existing.length) return null;
    if (existing[0].userUid && existing[0].userUid !== userUid && existing[0].mode !== 'demo') {
      throw new Error('FORBIDDEN');
    }

    const now = new Date();
    const updated = await db
      .update(floodAlerts)
      .set({
        status,
        acknowledgedAt: status === 'acknowledged' || status === 'under_assessment' ? now : existing[0].acknowledgedAt,
        resolvedAt: status === 'resolved' ? now : existing[0].resolvedAt,
      })
      .where(eq(floodAlerts.id, id))
      .returning();

    return updated.length ? rowToAlertRecord(updated[0]) : null;
  } catch (error: any) {
    if (error?.message === 'FORBIDDEN') throw error;
    console.error('Database update failed (updateFloodAlertStatus):', error);
    throw new Error('Unable to update flood alert status.', { cause: error });
  }
}

// --- Custom Geographical Regions ---
export async function listCustomRegions(userUid?: string): Promise<FloodRegionPreset[]> {
  try {
    const rows = await db
      .select()
      .from(regions)
      .orderBy(desc(regions.createdAt))
      .limit(50);

    const filtered = userUid ? rows.filter((r) => !r.createdByUid || r.createdByUid === userUid) : rows.filter((r) => !r.createdByUid);
    return filtered.map((r) => ({
      code: r.code,
      name: r.name,
      country: r.country,
      stateDistrict: r.stateDistrict,
      lat: r.lat,
      lon: r.lon,
      bbox: r.bboxJson,
      riverBasin: r.riverBasin || 'Custom Basin',
      historicalFloodCount: 2,
      isCustom: true,
    }));
  } catch (error) {
    console.error('Database query failed (listCustomRegions):', error);
    return [];
  }
}

export async function saveCustomRegion(
  region: FloodRegionPreset,
  userUid: string
): Promise<FloodRegionPreset> {
  try {
    await db
      .insert(regions)
      .values({
        code: region.code,
        name: region.name,
        country: region.country,
        stateDistrict: region.stateDistrict,
        lat: region.lat,
        lon: region.lon,
        bboxJson: region.bbox,
        riverBasin: region.riverBasin,
        createdByUid: userUid,
      })
      .onConflictDoUpdate({
        target: regions.code,
        set: {
          name: region.name,
          country: region.country,
          stateDistrict: region.stateDistrict,
          lat: region.lat,
          lon: region.lon,
          bboxJson: region.bbox,
          riverBasin: region.riverBasin,
        },
      });
    return { ...region, isCustom: true };
  } catch (error) {
    console.error('Database write failed (saveCustomRegion):', error);
    throw new Error('Unable to save custom monitoring region.', { cause: error });
  }
}

// --- Manual Authorized River Gauge Observations ---
export async function listManualRiverGauges(
  regionCode?: string,
  userUid?: string
): Promise<ManualRiverGaugeEntry[]> {
  try {
    const rows = regionCode
      ? await db
          .select()
          .from(riverGaugeObservations)
          .where(eq(riverGaugeObservations.regionCode, regionCode))
          .orderBy(desc(riverGaugeObservations.createdAt))
          .limit(30)
      : await db
          .select()
          .from(riverGaugeObservations)
          .orderBy(desc(riverGaugeObservations.createdAt))
          .limit(50);

    const filtered = userUid
      ? rows.filter((r) => !r.userUid || r.userUid === userUid)
      : rows;

    return filtered.map((r) => ({
      id: r.id,
      regionCode: r.regionCode,
      regionName: r.regionName,
      riverName: r.riverName,
      gaugeLocation: r.gaugeLocation,
      currentLevelMeters: r.currentLevelMeters,
      previousLevelMeters: r.previousLevelMeters ?? null,
      warningThresholdMeters: r.warningThresholdMeters ?? null,
      dangerThresholdMeters: r.dangerThresholdMeters ?? null,
      observationTime: r.observationTime,
      sourceOrigin: r.sourceOrigin,
      enteredByEmail: r.enteredByEmail,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    }));
  } catch (error) {
    console.error('Database query failed (listManualRiverGauges):', error);
    return [];
  }
}

export async function saveManualRiverGauge(
  entry: Omit<ManualRiverGaugeEntry, 'createdAt'>,
  userUid: string
): Promise<ManualRiverGaugeEntry> {
  try {
    const inserted = await db
      .insert(riverGaugeObservations)
      .values({
        id: entry.id,
        regionCode: entry.regionCode,
        regionName: entry.regionName,
        riverName: entry.riverName,
        gaugeLocation: entry.gaugeLocation,
        currentLevelMeters: entry.currentLevelMeters,
        previousLevelMeters: entry.previousLevelMeters,
        warningThresholdMeters: entry.warningThresholdMeters,
        dangerThresholdMeters: entry.dangerThresholdMeters,
        observationTime: entry.observationTime,
        sourceOrigin: entry.sourceOrigin,
        enteredByEmail: entry.enteredByEmail,
        userUid,
      })
      .returning();

    const row = inserted[0];
    return {
      ...entry,
      createdAt: row?.createdAt instanceof Date ? row.createdAt.toISOString() : new Date().toISOString(),
    };
  } catch (error) {
    console.error('Database write failed (saveManualRiverGauge):', error);
    throw new Error('Unable to record river gauge observation.', { cause: error });
  }
}

// --- Predictive Flood Risk Records ---
export async function listFloodPredictions(userUid?: string): Promise<FloodPredictionRecord[]> {
  try {
    const rows = await db
      .select()
      .from(floodPredictions)
      .orderBy(desc(floodPredictions.createdAt))
      .limit(60);

    const filtered = userUid
      ? rows.filter((r) => r.userUid === userUid || r.mode === 'demo' || !r.userUid)
      : rows.filter((r) => r.mode === 'demo');

    return filtered.map((r) => {
      const payload = (r.payloadJson || {}) as Partial<FloodPredictionRecord>;
      return {
        ...(payload as FloodPredictionRecord),
        id: r.id,
        regionCode: r.regionCode,
        regionName: r.regionName,
        mode: r.mode === 'demo' ? 'demo' : 'live',
        horizonHours: (r.horizonHours as 24 | 48 | 72) || 24,
        riskCategory: (r.riskCategory as FloodPredictionRecord['riskCategory']) || 'LOW',
        riskScore: r.riskScore,
        calibratedProbability: r.calibratedProbability ?? null,
        dataCompletenessPct: r.dataCompletenessPct,
        plainExplanation: r.explanation,
        createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      };
    });
  } catch (error) {
    console.error('Database query failed (listFloodPredictions):', error);
    return [];
  }
}

export async function saveFloodPrediction(
  record: FloodPredictionRecord,
  userUid: string
): Promise<FloodPredictionRecord> {
  try {
    await db
      .insert(floodPredictions)
      .values({
        id: record.id,
        regionCode: record.regionCode,
        regionName: record.regionName,
        mode: record.mode,
        horizonHours: record.horizonHours,
        modelType: record.modelType,
        riskCategory: record.riskCategory,
        riskScore: record.riskScore,
        calibratedProbability: record.calibratedProbability,
        dataCompletenessPct: record.dataCompletenessPct,
        explanation: record.plainExplanation,
        payloadJson: record as unknown as Record<string, unknown>,
        userUid,
      })
      .onConflictDoUpdate({
        target: floodPredictions.id,
        set: {
          riskCategory: record.riskCategory,
          riskScore: record.riskScore,
          calibratedProbability: record.calibratedProbability,
          explanation: record.plainExplanation,
          payloadJson: record as unknown as Record<string, unknown>,
        },
      });
    return record;
  } catch (error) {
    console.error('Database write failed (saveFloodPrediction):', error);
    throw new Error('Unable to save flood prediction record.', { cause: error });
  }
}

// --- Generated PDF Reports Ledger ---
export async function logGeneratedReport(params: {
  id: string;
  analysisId?: string | null;
  predictionId?: string | null;
  userUid: string;
  regionName: string;
}): Promise<GeneratedReportEntry> {
  try {
    const inserted = await db
      .insert(generatedReports)
      .values({
        id: params.id,
        analysisId: params.analysisId || null,
        predictionId: params.predictionId || null,
        userUid: params.userUid,
        regionName: params.regionName,
        reportFormat: 'PDF',
      })
      .returning();
    const row = inserted[0];
    return {
      id: params.id,
      analysisId: params.analysisId || null,
      predictionId: params.predictionId || null,
      regionName: params.regionName,
      reportFormat: 'PDF',
      createdAt: row?.createdAt instanceof Date ? row.createdAt.toISOString() : new Date().toISOString(),
    };
  } catch (error) {
    console.error('Database write failed (logGeneratedReport):', error);
    return {
      id: params.id,
      analysisId: params.analysisId || null,
      predictionId: params.predictionId || null,
      regionName: params.regionName,
      reportFormat: 'PDF',
      createdAt: new Date().toISOString(),
    };
  }
}

export async function listGeneratedReports(userUid?: string): Promise<GeneratedReportEntry[]> {
  try {
    const rows = await db
      .select()
      .from(generatedReports)
      .orderBy(desc(generatedReports.createdAt))
      .limit(40);

    const filtered = userUid ? rows.filter((r) => !r.userUid || r.userUid === userUid) : [];
    return filtered.map((r) => ({
      id: r.id,
      analysisId: r.analysisId ?? null,
      predictionId: r.predictionId ?? null,
      regionName: r.regionName,
      reportFormat: r.reportFormat,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    }));
  } catch (error) {
    console.error('Database query failed (listGeneratedReports):', error);
    return [];
  }
}

export async function recordSatelliteSearchCache(
  scenes: Array<{
    id: string;
    regionName: string;
    satellite: string;
    collection: string;
    datetime: string;
    cloudCover: number | null;
    gsdMeters: number;
    bbox: [number, number, number, number];
    thumbnailUrl: string | null;
    previewUrl: string | null;
  }>,
  userUid?: string
): Promise<void> {
  if (!scenes.length) return;
  try {
    await db.insert(satelliteObservations).values(
      scenes.slice(0, 6).map((s) => ({
        sceneId: s.id,
        regionName: s.regionName,
        satellite: s.satellite,
        collection: s.collection,
        acquisitionDate: s.datetime,
        cloudCover: s.cloudCover,
        gsdMeters: s.gsdMeters,
        bboxJson: s.bbox,
        thumbnailUrl: s.thumbnailUrl,
        previewUrl: s.previewUrl,
        sourceMode: 'live',
        userUid: userUid || null,
      }))
    );
  } catch {
    // Non-critical observation logging failure should never break STAC retrieval
  }
}

export async function recordRainfallLog(params: {
  regionName: string;
  lat: number;
  lon: number;
  windowType: string;
  source: string;
  observationTime: string;
  latestMm: number;
  accumulatedMm: number;
  series: Array<Record<string, unknown>>;
  userUid?: string;
}): Promise<void> {
  try {
    await db.insert(rainfallObservations).values({
      regionName: params.regionName,
      lat: params.lat,
      lon: params.lon,
      windowType: params.windowType,
      source: params.source,
      observationTime: params.observationTime,
      latestMm: params.latestMm,
      accumulatedMm: params.accumulatedMm,
      seriesJson: params.series,
      mode: 'live',
      userUid: params.userUid || null,
    });
  } catch {
    // Non-critical rainfall cache logging
  }
}
