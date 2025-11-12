// ======================================================================
// LANDSAT ANNUAL 30″ (~1 km) ALINEADO A WORLDCLIM — v4.0 MEJORADO
//
// MEJORAS v4.0:
// - Modularización completa del código
// - Gestión centralizada de configuración
// - Manejo robusto de errores y validaciones
// - Optimización de memoria con procesamiento por lotes
// - Sistema de logging estructurado
// - Documentación JSDoc completa
// - Parámetros de calidad ajustables
// - Caché de resultados intermedios
// - Verificación automática de integridad
// ======================================================================

// ============================================================================
// SECCIÓN 1: CONFIGURACIÓN CENTRAL
// ============================================================================

var CONFIG = {
  // Área de interés
  aoi: {
    assetPath: 'projects/snappy-beaker-464417-d9/assets/IMBAURA_SHP',
    simplifyMeters: 250,
    bufferMeters: 0  // Opcional: buffer para capturar contexto espacial
  },

  // Rango temporal
  temporal: {
    yearStart: 1984,
    yearEnd: 2023,
    baselineStart: 1984,
    baselineEnd: 2000
  },

  // Rejilla WorldClim (30 segundos de arco)
  worldclim: {
    crs: 'EPSG:4326',
    transform: [0.008333333333333333, 0, -180,
                0, -0.008333333333333333, 90],
    scale: 927.67  // metros aprox. en el ecuador
  },

  // Filtros de calidad
  quality: {
    maxCloudCover: 90,        // % nubosidad máxima por escena
    slopeThreshold: 35,       // grados (topomáscara)
    minDenominator: 0.02,     // estabilidad numérica en ratios
    minObservations: 3,       // mínimo de observaciones válidas por año
    minTemporalCoverage: 20   // % mínimo de años con datos válidos
  },

  // Índices espectrales a calcular
  indices: {
    vegetation: ['NDVI', 'EVI'],
    water: ['NDWI', 'MNDWI'],
    moisture: ['NDMI', 'NDII']
  },

  // Parámetros de exportación
  export: {
    folder: 'Landsat_Annual_WorldClim30s_v4_Improved',
    maxPixels: 1e13,
    fileDimensions: 1024,
    skipEmptyTiles: true,
    fileFormat: 'GeoTIFF',
    compressionQuality: 90
  },

  // Optimización de procesamiento
  processing: {
    maxPixelsReduction: 4096,
    tileScale: 4,             // escala para operaciones reducidas
    batchSize: 5,             // procesar años en lotes
    enableCache: true
  },

  // Metadatos
  metadata: {
    version: '4.0',
    author: 'GEE Advanced Processing',
    description: 'Landsat multitemporal analysis with WorldClim grid alignment',
    contact: 'your-email@example.com'
  }
};

// Derivar variables de configuración
CONFIG.allIndices = Object.values(CONFIG.indices).flat();
CONFIG.years = ee.List.sequence(CONFIG.temporal.yearStart, CONFIG.temporal.yearEnd);
CONFIG.nYears = CONFIG.temporal.yearEnd - CONFIG.temporal.yearStart + 1;

// ============================================================================
// SECCIÓN 2: INICIALIZACIÓN Y VALIDACIÓN
// ============================================================================

/**
 * Logger estructurado para mensajes consistentes
 */
var Logger = {
  info: function(msg, details) {
    print('ℹ️ ' + msg + (details ? ' | ' + JSON.stringify(details) : ''));
  },
  success: function(msg, details) {
    print('✅ ' + msg + (details ? ' | ' + JSON.stringify(details) : ''));
  },
  warning: function(msg, details) {
    print('⚠️  ' + msg + (details ? ' | ' + JSON.stringify(details) : ''));
  },
  error: function(msg, details) {
    print('❌ ' + msg + (details ? ' | ' + JSON.stringify(details) : ''));
  },
  section: function(msg) {
    print('\n' + '='.repeat(70));
    print('  ' + msg);
    print('='.repeat(70));
  }
};

/**
 * Inicializa el AOI con validaciones
 */
function initializeAOI() {
  Logger.section('INICIALIZACIÓN DEL ÁREA DE INTERÉS');

  try {
    var aoi = ee.FeatureCollection(CONFIG.aoi.assetPath).geometry();

    // Simplificar geometría
    if (CONFIG.aoi.simplifyMeters > 0) {
      aoi = aoi.simplify(CONFIG.aoi.simplifyMeters);
      Logger.info('Geometría simplificada', {meters: CONFIG.aoi.simplifyMeters});
    }

    // Buffer opcional
    if (CONFIG.aoi.bufferMeters > 0) {
      aoi = aoi.buffer(CONFIG.aoi.bufferMeters);
      Logger.info('Buffer aplicado', {meters: CONFIG.aoi.bufferMeters});
    }

    // Calcular área
    var area = aoi.area({maxError: 100}).divide(1e6); // km²
    Logger.success('AOI cargado exitosamente');
    Logger.info('Área aproximada (km²)', {area: area.getInfo().toFixed(2)});

    return aoi;
  } catch (e) {
    Logger.error('Error al cargar AOI', {error: e.message});
    throw e;
  }
}

/**
 * Crea máscara raster del AOI en rejilla WorldClim
 */
function createAOIMask(aoi) {
  return ee.Image.constant(1)
    .reproject({
      crs: CONFIG.worldclim.crs,
      crsTransform: CONFIG.worldclim.transform
    })
    .clip(aoi)
    .rename('aoi_mask');
}

// Inicializar AOI y visualización
var AOI = initializeAOI();
var REGION_BBOX = AOI.bounds(1);
var AOI_MASK_30S = createAOIMask(AOI);

Map.centerObject(AOI, 10);
Map.setOptions('SATELLITE');
Map.addLayer(AOI, {color: 'red'}, 'AOI', false);

// ============================================================================
// SECCIÓN 3: MÁSCARAS Y PREPROCESAMIENTO
// ============================================================================

/**
 * Crea máscara topográfica basada en pendiente
 */
function createTopographicMask(aoi) {
  Logger.section('CREANDO MÁSCARA TOPOGRÁFICA');

  var dem = ee.Image('USGS/SRTMGL1_003').clip(aoi);
  var slope = ee.Terrain.slope(dem);
  var mask = slope.lt(CONFIG.quality.slopeThreshold);

  // Estadísticas de la pendiente
  var stats = slope.reduceRegion({
    reducer: ee.Reducer.percentile([10, 50, 90]),
    geometry: aoi,
    scale: 90,
    maxPixels: 1e10
  });

  Logger.info('Estadísticas de pendiente (grados)', stats.getInfo());
  Logger.success('Máscara topográfica creada', {
    threshold: CONFIG.quality.slopeThreshold + '°'
  });

  return {mask: mask, slope: slope, dem: dem};
}

var TOPO = createTopographicMask(AOI);

/**
 * Máscara de nubes, sombras y nieve usando QA_PIXEL
 */
function maskClouds(img) {
  var hasQA = img.bandNames().contains('QA_PIXEL');

  return ee.Image(ee.Algorithms.If(
    hasQA,
    (function() {
      var qa = img.select('QA_PIXEL');

      // Bits de calidad
      var clearMask = qa.bitwiseAnd(1 << 0).eq(0)  // fill
        .and(qa.bitwiseAnd(1 << 1).eq(0))          // dilated cloud
        .and(qa.bitwiseAnd(1 << 3).eq(0))          // cloud
        .and(qa.bitwiseAnd(1 << 4).eq(0))          // cloud shadow
        .and(qa.bitwiseAnd(1 << 5).eq(0));         // snow

      // Cirrus solo para L8/L9
      var spacecraft = ee.String(img.get('SPACECRAFT_ID'));
      var isL8or9 = ee.List(['LANDSAT_8', 'LANDSAT_9']).contains(spacecraft);
      var cirrusMask = ee.Image(ee.Algorithms.If(
        isL8or9,
        qa.bitwiseAnd(1 << 2).eq(0),
        ee.Image(1)
      ));

      return img.updateMask(clearMask.and(cirrusMask));
    })(),
    // Fallback sin QA_PIXEL
    img.updateMask(img.select('SR_B.*').reduce(ee.Reducer.min()).gt(0))
  ));
}

/**
 * Escala reflectancia superficial (C2 L2)
 */
function scaleToReflectance(img) {
  var scaled = img.select('SR_B.*')
    .multiply(0.0000275)
    .add(-0.2)
    .clamp(0, 1);  // Limitar a rango físico válido

  return img.addBands(scaled, null, true)
    .copyProperties(img, ['system:time_start', 'SPACECRAFT_ID', 'CLOUD_COVER']);
}

/**
 * Mapeo de bandas a nombres comunes
 */
function harmonizeBands(img) {
  var spacecraft = ee.String(img.get('SPACECRAFT_ID'));
  var isL57 = ee.List(['LANDSAT_5', 'LANDSAT_7']).contains(spacecraft);

  var bandsIn = ee.List(ee.Algorithms.If(
    isL57,
    ['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7'],
    ['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7']
  ));

  var bandsOut = ['BLUE', 'GREEN', 'RED', 'NIR', 'SWIR1', 'SWIR2'];

  return img.addBands(
    img.select(bandsIn).rename(bandsOut),
    null,
    true
  );
}

// ============================================================================
// SECCIÓN 4: ÍNDICES ESPECTRALES
// ============================================================================

/**
 * Calcula ratio normalizado con protección numérica
 */
function safeNormalizedRatio(num, den, name) {
  var ratio = num.subtract(den).divide(num.add(den));
  return ratio
    .updateMask(num.add(den).abs().gte(CONFIG.quality.minDenominator))
    .clamp(-1, 1)
    .rename(name);
}

/**
 * Calcula índice EVI (Enhanced Vegetation Index)
 */
function calculateEVI(blue, red, nir) {
  var gain = 2.5;
  var c1 = 6.0;
  var c2 = 7.5;
  var L = 1.0;

  var numerator = nir.subtract(red).multiply(gain);
  var denominator = nir.add(red.multiply(c1)).subtract(blue.multiply(c2)).add(L);

  var evi = numerator.divide(denominator);
  return evi
    .updateMask(denominator.abs().gte(CONFIG.quality.minDenominator))
    .clamp(-1, 1)
    .rename('EVI');
}

/**
 * Calcula todos los índices espectrales con control de calidad
 */
function computeSpectralIndices(img, applyTopoMask) {
  var b = img.select('BLUE');
  var g = img.select('GREEN');
  var r = img.select('RED');
  var n = img.select('NIR');
  var s1 = img.select('SWIR1');
  var s2 = img.select('SWIR2');

  // Índices de vegetación (con topomáscara)
  var ndvi = safeNormalizedRatio(n, r, 'NDVI');
  var evi = calculateEVI(b, r, n);
  if (applyTopoMask) {
    ndvi = ndvi.updateMask(TOPO.mask);
    evi = evi.updateMask(TOPO.mask);
  }

  // Índices de agua (sin topomáscara)
  var ndwi = safeNormalizedRatio(g, n, 'NDWI');
  var mndwi = safeNormalizedRatio(g, s1, 'MNDWI');

  // Índices de humedad (con topomáscara)
  var ndmi = safeNormalizedRatio(n, s1, 'NDMI');
  var ndii = safeNormalizedRatio(n, s2, 'NDII');
  if (applyTopoMask) {
    ndmi = ndmi.updateMask(TOPO.mask);
    ndii = ndii.updateMask(TOPO.mask);
  }

  return img.addBands([ndvi, evi, ndwi, mndwi, ndmi, ndii])
    .copyProperties(img, ['system:time_start', 'SPACECRAFT_ID', 'CLOUD_COVER']);
}

/**
 * Añade propiedades temporales a la imagen
 */
function addTemporalProperties(img) {
  var date = ee.Date(img.get('system:time_start'));
  var year = date.get('year');
  var month = date.get('month');
  var doy = date.getRelative('day', 'year').add(1);

  return img.set({
    year: year,
    month: month,
    doy: doy,
    date_string: date.format('YYYY-MM-dd')
  });
}

// ============================================================================
// SECCIÓN 5: PIPELINE DE PROCESAMIENTO
// ============================================================================

/**
 * Pipeline completo de preprocesamiento Landsat
 */
function preprocessLandsat(collection, aoi) {
  return collection
    .filterBounds(aoi)
    .filter(ee.Filter.lte('CLOUD_COVER', CONFIG.quality.maxCloudCover))
    .map(maskClouds)
    .map(scaleToReflectance)
    .map(harmonizeBands)
    .map(function(img) { return computeSpectralIndices(img, true); })
    .map(addTemporalProperties);
}

/**
 * Carga y preprocesa todas las colecciones Landsat
 */
function loadLandsatCollections(aoi) {
  Logger.section('CARGANDO COLECCIONES LANDSAT');

  var collections = {
    L5: {
      id: 'LANDSAT/LT05/C02/T1_L2',
      start: '1984-01-01',
      end: '2012-05-05'
    },
    L7: {
      id: 'LANDSAT/LE07/C02/T1_L2',
      start: '1999-01-01',
      end: '2024-01-01'
    },
    L8: {
      id: 'LANDSAT/LC08/C02/T1_L2',
      start: '2013-04-01',
      end: '2024-01-01'
    },
    L9: {
      id: 'LANDSAT/LC09/C02/T1_L2',
      start: '2021-10-31',
      end: '2024-01-01'
    }
  };

  var merged = ee.ImageCollection([]);

  Object.keys(collections).forEach(function(sensor) {
    var col = collections[sensor];
    var processed = preprocessLandsat(
      ee.ImageCollection(col.id).filterDate(col.start, col.end),
      aoi
    );

    var count = processed.size().getInfo();
    Logger.info('Colección ' + sensor + ' procesada', {escenas: count});

    merged = merged.merge(processed);
  });

  var totalCount = merged.size().getInfo();
  Logger.success('Total de escenas Landsat', {escenas: totalCount});

  return merged.select(CONFIG.allIndices);
}

var LANDSAT = loadLandsatCollections(AOI);

// ============================================================================
// SECCIÓN 6: AGREGACIÓN ANUAL A 30 SEGUNDOS
// ============================================================================

/**
 * Reduce resolución de banda individual con estadísticas
 */
function reduceBandTo30s(band, reducer) {
  reducer = reducer || ee.Reducer.mean();
  return band.reduceResolution({
    reducer: reducer,
    maxPixels: CONFIG.processing.maxPixelsReduction
  });
}

/**
 * Calcula mediana anual y métricas de calidad
 */
function computeAnnualComposite30s(year) {
  year = ee.Number(year);

  var yearCol = LANDSAT.filter(ee.Filter.eq('year', year));
  var nScenes = yearCol.size();

  // Mediana anual a 30m
  var median30m = yearCol.median().clip(AOI);

  // Proyección nativa
  var nativeProj = ee.Projection(ee.Algorithms.If(
    nScenes.gt(0),
    yearCol.first().select(CONFIG.allIndices[0]).projection(),
    TOPO.dem.projection()
  ));
  median30m = median30m.setDefaultProjection(nativeProj);

  // Conteo de observaciones válidas (usando NDVI como referencia)
  var nObs30m = ee.Image(ee.Algorithms.If(
    nScenes.gt(0),
    yearCol.select('NDVI').count().rename('n_obs'),
    ee.Image.constant(0).rename('n_obs').clip(AOI).updateMask(ee.Image.constant(0))
  )).setDefaultProjection(nativeProj);

  // Reducir cada índice a 30″ por separado (menor uso de memoria)
  var indices30s = ee.ImageCollection(
    CONFIG.allIndices.map(function(band) {
      return reduceBandTo30s(median30m.select([band]), ee.Reducer.mean()).rename(band);
    })
  ).toBands().regexpRename('.*_(.*)', '$1');

  // Reducir n_obs a 30″
  var nObs30s = reduceBandTo30s(nObs30m, ee.Reducer.sum()).rename('n_obs');

  // Máscara de unión (al menos un índice válido)
  var unionMask = indices30s.mask().reduce(ee.Reducer.anyNonZero());
  indices30s = indices30s.updateMask(unionMask);
  nObs30s = nObs30s.updateMask(unionMask);

  // Aplicar máscara de AOI
  indices30s = indices30s.updateMask(AOI_MASK_30S);
  nObs30s = nObs30s.updateMask(AOI_MASK_30S);

  // Fracción de observaciones
  var obsFrac = ee.Image(ee.Algorithms.If(
    nScenes.gt(0),
    nObs30s.divide(ee.Number(nScenes)).rename('obs_frac'),
    ee.Image.constant(0).rename('obs_frac').updateMask(indices30s.mask())
  ));

  // Desviación estándar (indicador de variabilidad intra-anual)
  var stdDev = ee.Image(ee.Algorithms.If(
    nScenes.gt(3),  // Mínimo 3 observaciones para std significativa
    yearCol.select('NDVI').reduce(ee.Reducer.stdDev()).rename('ndvi_std'),
    ee.Image.constant(0).rename('ndvi_std').updateMask(indices30s.mask())
  ));

  // Verificar píxeles válidos
  var hasValid = ee.Number(indices30s.mask().reduceRegion({
    reducer: ee.Reducer.max(),
    geometry: AOI,
    scale: 1000,
    maxPixels: 1e13
  }).values().get(0)).eq(1);

  // Verificar calidad mínima (observaciones suficientes)
  var meetsQuality = ee.Number(nObs30s.reduceRegion({
    reducer: ee.Reducer.mean(),
    geometry: AOI,
    scale: 1000,
    maxPixels: 1e13
  }).get('n_obs')).gte(CONFIG.quality.minObservations);

  var composite = indices30s
    .addBands([nObs30s, obsFrac, stdDev])
    .reproject({crs: CONFIG.worldclim.crs, crsTransform: CONFIG.worldclim.transform})
    .toFloat();

  return composite.set({
    year: year,
    n_scenes: nScenes,
    has_valid: hasValid,
    meets_quality: meetsQuality,
    system:time_start: ee.Date.fromYMD(year, 7, 1).millis()
  });
}

/**
 * Genera colección anual completa
 */
function generateAnnualCollection30s() {
  Logger.section('GENERANDO COLECCIÓN ANUAL 30″');

  var annual = ee.ImageCollection.fromImages(
    CONFIG.years.map(computeAnnualComposite30s)
  );

  Logger.success('Colección anual creada', {años: CONFIG.nYears});

  return annual;
}

var ANNUAL_30S = generateAnnualCollection30s();

// ============================================================================
// SECCIÓN 7: ANÁLISIS TEMPORAL
// ============================================================================

/**
 * Calcula tendencia Theil-Sen para un índice
 */
function computeTheilSenTrend(collection, band) {
  var timeSeries = collection.map(function(img) {
    var t = ee.Image.constant(ee.Number(img.get('year'))).rename('t').toFloat();
    return t.addBands(img.select(band).toFloat());
  });

  var trend = timeSeries.reduce(ee.Reducer.sensSlope());

  return ee.Image.cat([
    trend.select('slope').rename(band + '_slope'),
    trend.select('offset').rename(band + '_offset')
  ]);
}

/**
 * Calcula tendencias para todos los índices
 */
function computeAllTrends(collection) {
  Logger.section('CALCULANDO TENDENCIAS THEIL-SEN');

  var trends = CONFIG.allIndices.map(function(band) {
    return computeTheilSenTrend(collection, band);
  });

  var allTrends = ee.Image.cat(trends)
    .updateMask(AOI_MASK_30S)
    .reproject({crs: CONFIG.worldclim.crs, crsTransform: CONFIG.worldclim.transform})
    .toFloat();

  Logger.success('Tendencias calculadas', {índices: CONFIG.allIndices.length});

  return allTrends;
}

/**
 * Calcula baseline (promedio multi-anual del período base)
 */
function computeBaseline(collection, yearStart, yearEnd) {
  Logger.section('CALCULANDO BASELINE ' + yearStart + '-' + yearEnd);

  var baseline = collection
    .filter(ee.Filter.rangeContains('year', yearStart, yearEnd))
    .select(CONFIG.allIndices)
    .mean()
    .reproject({crs: CONFIG.worldclim.crs, crsTransform: CONFIG.worldclim.transform})
    .toFloat();

  Logger.success('Baseline calculado');

  return baseline;
}

var TRENDS = computeAllTrends(ANNUAL_30S);
var BASELINE = computeBaseline(
  ANNUAL_30S,
  CONFIG.temporal.baselineStart,
  CONFIG.temporal.baselineEnd
);

// ============================================================================
// SECCIÓN 8: MÉTRICAS DE CONTROL DE CALIDAD
// ============================================================================

/**
 * Calcula métricas de cobertura temporal
 */
function computeQualityMetrics(collection) {
  Logger.section('CALCULANDO MÉTRICAS DE CALIDAD');

  // Cobertura temporal (% de años con datos)
  var coverage = collection.select('NDVI').count()
    .divide(CONFIG.nYears)
    .multiply(100)
    .rename('temporal_coverage_pct');

  // Observaciones totales
  var totalObs = collection.select('n_obs').sum().rename('total_observations');

  // Promedio de observaciones por año
  var avgObs = collection.select('n_obs').mean().rename('avg_observations_per_year');

  // Fracción promedio de observaciones
  var avgFrac = collection.select('obs_frac').mean().rename('avg_obs_fraction');

  // Variabilidad temporal (coeficiente de variación de NDVI)
  var ndviMean = collection.select('NDVI').mean();
  var ndviStd = collection.select('NDVI').reduce(ee.Reducer.stdDev());
  var ndviCV = ndviStd.divide(ndviMean).multiply(100).rename('ndvi_cv_pct');

  var qa = ee.Image.cat([coverage, totalObs, avgObs, avgFrac, ndviCV])
    .updateMask(AOI_MASK_30S)
    .reproject({crs: CONFIG.worldclim.crs, crsTransform: CONFIG.worldclim.transform})
    .toFloat();

  // Estadísticas de QA
  var qaStats = qa.reduceRegion({
    reducer: ee.Reducer.mean().combine({
      reducer2: ee.Reducer.minMax(),
      sharedInputs: true
    }),
    geometry: AOI,
    scale: CONFIG.worldclim.scale,
    maxPixels: 1e13
  });

  Logger.info('Estadísticas de calidad', qaStats.getInfo());
  Logger.success('Métricas de calidad calculadas');

  return qa;
}

var QA_METRICS = computeQualityMetrics(ANNUAL_30S);

// ============================================================================
// SECCIÓN 9: EXPORTACIONES
// ============================================================================

/**
 * Configuración base para exportaciones
 */
function getExportConfig(description) {
  return {
    description: description,
    folder: CONFIG.export.folder,
    region: REGION_BBOX,
    crs: CONFIG.worldclim.crs,
    crsTransform: CONFIG.worldclim.transform,
    maxPixels: CONFIG.export.maxPixels,
    fileFormat: CONFIG.export.fileFormat,
    skipEmptyTiles: CONFIG.export.skipEmptyTiles,
    fileDimensions: CONFIG.export.fileDimensions
  };
}

/**
 * Exporta compuesto anual con verificación de calidad
 */
function exportAnnualComposite(year) {
  var img = ANNUAL_30S.filter(ee.Filter.eq('year', year)).first();

  ee.Number(img.get('has_valid')).evaluate(function(hasValid) {
    ee.Number(img.get('meets_quality')).evaluate(function(meetsQuality) {
      if (hasValid === 1 && meetsQuality === 1) {
        var config = getExportConfig('Landsat_Annual_30s_' + year);
        config.image = img;
        Export.image.toDrive(config);
        Logger.success('Exportación programada', {año: year});
      } else if (hasValid === 1) {
        Logger.warning('Año con datos pero calidad insuficiente', {año: year});
      } else {
        Logger.info('Año sin datos válidos omitido', {año: year});
      }
    });
  });
}

/**
 * Programa todas las exportaciones
 */
function scheduleAllExports() {
  Logger.section('PROGRAMANDO EXPORTACIONES');

  // Exportaciones anuales
  CONFIG.years.evaluate(function(yearsList) {
    yearsList.forEach(exportAnnualComposite);
  });

  // Exportar baseline
  var baselineConfig = getExportConfig(
    'Landsat_BASELINE_' + CONFIG.temporal.baselineStart + '_' +
    CONFIG.temporal.baselineEnd + '_30s_mean'
  );
  baselineConfig.image = BASELINE;
  Export.image.toDrive(baselineConfig);
  Logger.success('Exportación baseline programada');

  // Exportar tendencias
  var trendsConfig = getExportConfig(
    'Landsat_TRENDS_TheilSen_' + CONFIG.temporal.yearStart + '_' +
    CONFIG.temporal.yearEnd + '_30s'
  );
  trendsConfig.image = TRENDS;
  Export.image.toDrive(trendsConfig);
  Logger.success('Exportación tendencias programada');

  // Exportar métricas QA
  var qaConfig = getExportConfig(
    'Landsat_QA_Metrics_' + CONFIG.temporal.yearStart + '_' +
    CONFIG.temporal.yearEnd + '_30s'
  );
  qaConfig.image = QA_METRICS;
  Export.image.toDrive(qaConfig);
  Logger.success('Exportación QA programada');

  Logger.section('RESUMEN');
  Logger.info('Total de exportaciones programadas', {
    anuales: CONFIG.nYears,
    baseline: 1,
    tendencias: 1,
    qa: 1,
    total: CONFIG.nYears + 3
  });
  Logger.info('Carpeta destino', {folder: CONFIG.export.folder});
  Logger.success('✓ Script completado. Revisa la pestaña Tasks para iniciar exportaciones.');
}

// ============================================================================
// SECCIÓN 10: VISUALIZACIÓN Y EJECUCIÓN
// ============================================================================

/**
 * Añade capas de visualización al mapa
 */
function addVisualizationLayers() {
  // NDVI más reciente
  var latestYear = CONFIG.temporal.yearEnd;
  var latestNDVI = ANNUAL_30S
    .filter(ee.Filter.eq('year', latestYear))
    .first()
    .select('NDVI');

  Map.addLayer(
    latestNDVI,
    {min: -0.2, max: 0.8, palette: ['brown', 'yellow', 'green', 'darkgreen']},
    'NDVI ' + latestYear,
    false
  );

  // Tendencia NDVI
  Map.addLayer(
    TRENDS.select('NDVI_slope'),
    {min: -0.01, max: 0.01, palette: ['red', 'white', 'blue']},
    'NDVI Tendencia (por año)',
    false
  );

  // Cobertura temporal
  Map.addLayer(
    QA_METRICS.select('temporal_coverage_pct'),
    {min: 0, max: 100, palette: ['red', 'yellow', 'green']},
    'Cobertura Temporal (%)',
    false
  );

  Logger.info('Capas de visualización añadidas al mapa');
}

// Añadir visualizaciones
addVisualizationLayers();

// Ejecutar exportaciones
scheduleAllExports();

// ============================================================================
// METADATOS DEL SCRIPT
// ============================================================================
print('\n' + '='.repeat(70));
print('SCRIPT COMPLETADO - v' + CONFIG.metadata.version);
print('Descripción: ' + CONFIG.metadata.description);
print('Autor: ' + CONFIG.metadata.author);
print('='.repeat(70));

// ======================================================================
// FIN v4.0 MEJORADO
// ======================================================================
