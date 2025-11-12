# Guía Rápida: Landsat WorldClim Analysis v4.0

## Inicio Rápido (5 minutos)

### 1. Preparación

**Requisitos:**
- Cuenta de Google Earth Engine activada
- Asset de shapefile subido a GEE
- Espacio en Google Drive (~500 MB para 40 años)

### 2. Configuración Mínima

Abre el script `gee_landsat_worldclim_v4.0_improved.js` y ajusta **SOLO** estas líneas:

```javascript
// LÍNEA ~40-45: Cambia la ruta de tu AOI
aoi: {
  assetPath: 'projects/YOUR-PROJECT/assets/YOUR-SHAPEFILE',  // ⬅️ CAMBIAR AQUÍ
  simplifyMeters: 250,
  bufferMeters: 0
}

// LÍNEA ~90: Cambia la carpeta de exportación (opcional)
export: {
  folder: 'MiAnalisisLandsat',  // ⬅️ CAMBIAR AQUÍ (opcional)
  ...
}
```

### 3. Ejecutar

1. **Pega el script** en el Code Editor de GEE
2. **Click en "Run"** (arriba)
3. **Espera 30-60 segundos** a que aparezcan mensajes en la consola
4. **Revisa la consola** para verificar que todo está OK:
   ```
   ======================================================================
     INICIALIZACIÓN DEL ÁREA DE INTERÉS
   ======================================================================
   ✅ AOI cargado exitosamente
   ℹ️ Área aproximada (km²) | {"area": "1234.56"}
   ```

5. **Ve a la pestaña "Tasks"** (derecha)
6. **Click en "RUN"** para cada tarea (o selecciona todas y click "Run all")

### 4. Descargar Resultados

**En Google Drive:**
- Carpeta: `MiAnalisisLandsat` (o el nombre que hayas puesto)
- Archivos: 43 GeoTIFFs (40 años + 3 productos derivados)
- **Tiempo estimado de procesamiento:** 2-6 horas (depende de la cola de GEE)

---

## ¿Qué obtengo?

### Productos Principales

| Archivo | Descripción | Uso |
|---------|-------------|-----|
| `Landsat_Annual_30s_YYYY.tif` | Compuesto anual con 6 índices + QA | Series temporales |
| `Landsat_BASELINE_1984_2000_30s_mean.tif` | Promedio 1984-2000 | Referencia histórica |
| `Landsat_TRENDS_TheilSen_1984_2023_30s.tif` | Tendencias a largo plazo | Cambios |
| `Landsat_QA_Metrics_1984_2023_30s.tif` | Métricas de calidad | Validación |

### Índices Incluidos

1. **NDVI** - Vegetación
2. **EVI** - Vegetación mejorada
3. **NDWI** - Agua
4. **MNDWI** - Agua modificada
5. **NDMI** - Humedad
6. **NDII** - Humedad infrarroja

---

## Parámetros Ajustables (Opcionales)

### Para Áreas Tropicales Húmedas

```javascript
quality: {
  maxCloudCover: 95,        // Más permisivo con nubes
  minObservations: 5,       // Más observaciones para compensar nubes
  ...
}
```

### Para Áreas Montañosas

```javascript
quality: {
  slopeThreshold: 25,       // Más restrictivo con pendiente
  ...
}
```

### Para Áreas Muy Grandes (>50,000 km²)

```javascript
export: {
  fileDimensions: 512,      // Tiles más pequeños
  ...
},
processing: {
  maxPixelsReduction: 2048, // Reducir píxeles por tile
  tileScale: 8,             // Aumentar escala
}
```

---

## Solución Rápida de Problemas

### ❌ "Asset not found"

**Solución:**
```javascript
// Verifica la ruta completa en tu panel de Assets
assetPath: 'projects/snappy-beaker-464417-d9/assets/IMBAURA_SHP'
// No debe tener espacios ni caracteres especiales
```

### ❌ "Computation timed out"

**Solución 1:** Reduce el rango temporal
```javascript
temporal: {
  yearStart: 2000,  // En lugar de 1984
  yearEnd: 2023
}
```

**Solución 2:** Simplifica más el AOI
```javascript
aoi: {
  simplifyMeters: 1000,  // En lugar de 250
  ...
}
```

### ❌ Exportaciones vacías (0 KB)

**Normal para:**
- Años 1984-1987 (poco Landsat 5 al inicio)
- Revisa la consola para mensajes como:
  ```
  ⏭️  Año 1984 omitido (sin píxeles válidos en AOI).
  ```

**Si afecta a muchos años:**
- Aumenta `maxCloudCover` a 95
- Revisa que el AOI tiene cobertura Landsat (no océano)

### ❌ "Too many concurrent operations"

**Solución:**
- NO ejecutes el script múltiples veces seguidas
- Espera a que terminen las tareas anteriores
- Si necesitas cancelar: Tasks → Select all → Cancel

---

## Visualización Rápida en QGIS

### 1. Cargar un Compuesto Anual

1. **Arrastra** `Landsat_Annual_30s_2023.tif` a QGIS
2. **Click derecho** → Properties → Symbology
3. **Render type:** Singleband pseudocolor
4. **Band:** NDVI (Banda 1)
5. **Min:** -0.2, **Max:** 0.8
6. **Color ramp:** RdYlGn (invertir)

### 2. Visualizar Tendencias

1. **Arrastra** `Landsat_TRENDS_TheilSen_1984_2023_30s.tif`
2. **Band:** NDVI_slope (Banda 1)
3. **Min:** -0.01, **Max:** 0.01
4. **Color ramp:** RdBu (azul = recuperación, rojo = degradación)

### 3. Evaluar Calidad

1. **Arrastra** `Landsat_QA_Metrics_1984_2023_30s.tif`
2. **Band:** temporal_coverage_pct (Banda 1)
3. **Min:** 0, **Max:** 100
4. **Color ramp:** Greens (verde oscuro = >80% cobertura)

---

## Análisis Rápido en Python

### Instalación

```bash
pip install rasterio matplotlib numpy pandas
```

### Código Ejemplo

```python
import rasterio
import numpy as np
import matplotlib.pyplot as plt

# 1. CARGAR TENDENCIA NDVI
with rasterio.open('Landsat_TRENDS_TheilSen_1984_2023_30s.tif') as src:
    ndvi_slope = src.read(1)
    meta = src.meta

# 2. ESTADÍSTICAS
print(f"Tendencia media: {np.nanmean(ndvi_slope):.6f} NDVI/año")
print(f"Cambio total (40 años): {np.nanmean(ndvi_slope) * 40:.4f}")

# 3. CLASIFICAR PÍXELES
degradacion = (ndvi_slope < -0.005).sum()
estable = ((ndvi_slope >= -0.005) & (ndvi_slope <= 0.005)).sum()
recuperacion = (ndvi_slope > 0.005).sum()

print(f"\nDegradación: {degradacion:,} píxeles ({degradacion/ndvi_slope.size*100:.1f}%)")
print(f"Estable: {estable:,} píxeles ({estable/ndvi_slope.size*100:.1f}%)")
print(f"Recuperación: {recuperacion:,} píxeles ({recuperacion/ndvi_slope.size*100:.1f}%)")

# 4. VISUALIZAR
fig, ax = plt.subplots(figsize=(12, 8))
im = ax.imshow(ndvi_slope, cmap='RdYlGn', vmin=-0.01, vmax=0.01)
plt.colorbar(im, label='NDVI slope (por año)', shrink=0.8)
ax.set_title('Tendencias NDVI 1984-2023', fontsize=14)
ax.axis('off')
plt.tight_layout()
plt.savefig('ndvi_trends.png', dpi=300, bbox_inches='tight')
plt.show()

print("\n✅ Mapa guardado: ndvi_trends.png")
```

**Salida esperada:**
```
Tendencia media: 0.002345 NDVI/año
Cambio total (40 años): 0.0938

Degradación: 12,456 píxeles (8.2%)
Estable: 98,765 píxeles (65.3%)
Recuperación: 40,123 píxeles (26.5%)

✅ Mapa guardado: ndvi_trends.png
```

---

## Análisis de Serie Temporal

### Extraer valores para un punto

```python
import rasterio
import glob
import pandas as pd

# Coordenadas del punto de interés (lon, lat)
lon, lat = -78.5, 0.5

# Leer todos los compuestos anuales
files = sorted(glob.glob('Landsat_Annual_30s_*.tif'))
data = []

for f in files:
    year = int(f.split('_')[-1].replace('.tif', ''))
    with rasterio.open(f) as src:
        # Convertir coordenadas a índices de píxel
        row, col = src.index(lon, lat)
        # Leer bandas (NDVI, EVI, NDWI, MNDWI, NDMI, NDII)
        vals = src.read()[:6, row, col]
        data.append([year] + vals.tolist())

# Crear DataFrame
df = pd.DataFrame(data, columns=['Year', 'NDVI', 'EVI', 'NDWI', 'MNDWI', 'NDMI', 'NDII'])

# Visualizar serie temporal
df.plot(x='Year', y=['NDVI', 'EVI'], figsize=(12, 6))
plt.title(f'Serie Temporal en ({lon}, {lat})')
plt.ylabel('Índice')
plt.grid(True, alpha=0.3)
plt.tight_layout()
plt.savefig('serie_temporal.png', dpi=300)
plt.show()

# Guardar CSV
df.to_csv('serie_temporal.csv', index=False)
print("✅ Serie temporal guardada: serie_temporal.csv")
```

---

## FAQ Rápidas

### ¿Cuánto tiempo tarda?

- **Script en GEE:** 30-60 segundos
- **Procesamiento en servidores:** 2-6 horas (depende de cola)
- **Descarga desde Drive:** 10-30 minutos (500 MB)

### ¿Puedo cambiar el período temporal?

Sí, ajusta en CONFIG:
```javascript
temporal: {
  yearStart: 1990,  // Cambia aquí
  yearEnd: 2020,    // Y aquí
  ...
}
```

### ¿Puedo usar otro shapefile?

Sí, solo cambia `assetPath`:
```javascript
assetPath: 'projects/YOUR-PROJECT/assets/YOUR-SHAPEFILE'
```

### ¿Qué resolución tienen los resultados?

- **Espacial:** 30 segundos de arco (~1 km, exactamente 927.67 m en el ecuador)
- **Temporal:** Anual (mediana de todas las escenas del año)
- **Espectral:** 6 índices espectrales

### ¿Puedo añadir más índices?

Sí, añade en `computeSpectralIndices()`:
```javascript
// Ejemplo: SAVI
var savi = n.subtract(r)
  .divide(n.add(r).add(0.5))
  .multiply(1.5)
  .rename('SAVI');

return img.addBands([ndvi, evi, ndwi, mndwi, ndmi, ndii, savi]);  // Añade aquí
```

Y actualiza CONFIG:
```javascript
allIndices: ['NDVI', 'EVI', 'NDWI', 'MNDWI', 'NDMI', 'NDII', 'SAVI']
```

### ¿Cómo cito este trabajo?

**Sugerencia:**
> Landsat multitemporal analysis (1984-2023) processed using Google Earth Engine.
> Data: USGS Landsat Collection 2 Level 2. Grid alignment: WorldClim 30 arcsec.
> Processing: [Tu nombre/institución], [Año].

---

## Siguiente Paso

Para análisis avanzados, consulta la **[Documentación Completa](LANDSAT_WORLDCLIM_DOCUMENTATION.md)** que incluye:

- Detalles de cada índice espectral
- Interpretación de tendencias Theil-Sen
- Análisis de anomalías
- Detección de cambios
- Optimización para áreas grandes
- Integración con datos climáticos

---

## Recursos Adicionales

- 📖 [Documentación GEE](https://developers.google.com/earth-engine)
- 🛰️ [Landsat Collection 2](https://www.usgs.gov/landsat-missions/landsat-collection-2)
- 🌍 [WorldClim](https://www.worldclim.org/)
- 💬 [GEE Developers Forum](https://groups.google.com/g/google-earth-engine-developers)

---

**¡Listo para empezar!** 🚀

Si tienes problemas, revisa la sección de "Solución de Problemas" en la documentación completa.
