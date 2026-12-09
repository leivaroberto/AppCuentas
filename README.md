# Mis Tickets - App de Gestión de Gastos

## 🎯 ¿Qué es?
App web para registrar y analizar tus gastos con fotos de tickets. Incluye autenticación segura (WebAuthn + contraseña), análisis por categoría, presupuestos y exportación de datos.

## ⚡ Características

### 💳 Gestión de Gastos
- Registrar gastos manualmente
- Capturar fotos de tickets, leer QR fiscales compatibles y reconocer texto (procesamiento de imagen local)
- Categorización automática
- Búsqueda y filtros avanzados
- Exportar a CSV

### 📊 Análisis
- Resumen por mes
- Gráficos por categoría
- Alertas de presupuesto
- Gastos recurrentes
- División de gastos

### 🔐 Privacidad y Seguridad
- **WebAuthn** - Autenticación biométrica (huella, rostro, PIN)
- **Contraseña** - Desbloqueo con contraseña en desktop (hash SHA-256)
- Bloqueo automático de pantalla
- Datos guardados localmente en el navegador

### 📱 Multiplataforma
- Funciona en desktop y móvil
- Progressive Web App (PWA)
- Offline ready
- Sincronización local automática

## 🚀 Comenzar

### Instalación
```bash
# Clonar o descargar el proyecto
git clone <repo>
cd AppCuentas

# Instalar dependencias
npm install

# Ejecutar tests
npm test

# Servir localmente
npm start
# o usar: python -m http.server 8000
```

### Uso
1. Abrir `index.html` en un navegador moderno (Chrome, Firefox, Safari, Edge)
2. En la primera vez: Activar bloqueo en Ajustes → Privacidad
3. Configurar contraseña (optional, solo desktop)
4. Registrar gastos y analizar datos

## 🔑 Funcionalidades Principales

### Bloqueo de Pantalla
- **Desktop**: WebAuthn + Contraseña hasheada (SHA-256)
- **Móvil**: WebAuthn (biometría/PIN del dispositivo)
- Contraseña mínimo 4 caracteres

### Análisis y Presupuestos
- Ver gastos por mes, categoría y comercio
- Alertas cuando te acercas al límite mensual
- Gráficos visuales del gasto

### Búsqueda y Filtros
- Por fecha, importe, categoría, comercio
- Resultados en tiempo real

### Compartir y Exportar
- Dividir gastos entre personas
- Exportar movimientos a CSV
- Copia de seguridad local

## 🛠️ Tecnología

- **Frontend**: HTML, CSS, JavaScript (ES6+)
- **Almacenamiento**: localStorage del navegador
- **Autenticación**: WebAuthn API + SHA-256
- **Offline**: Service Worker
- **Testing**: Node.js built-in test runner

## 📋 Estructura de Archivos

```
AppCuentas/
├── index.html              - Estructura principal
├── styles.css              - Estilos visuales
├── app.js                  - Lógica de la aplicación
├── privacy.js              - Autenticación y bloqueo
├── privacy-utils.js        - Funciones WebAuthn
├── expense-utils.js        - Utilidades de gastos
├── service-worker.js       - Cache y offline
├── manifest.webmanifest    - Config PWA
├── package.json            - Dependencias
├── icon-192.png            - Ícono 192x192
├── icon-512.png            - Ícono 512x512
└── *.test.js               - Tests unitarios
```

## 🧪 Testing

```bash
# Ejecutar todos los tests
npm test

# Resultado esperado: 15/15 ✅
# Tests cubren:
# - Parsing de tickets
# - Cálculo de división de gastos
# - Filtros y análisis
# - Autenticación WebAuthn
# - Generación de CSV
# - Recurrencias
```

## 🔐 Privacidad y Datos

- ✅ **Datos locales**: Todo se guarda en el navegador (localStorage)
- ✅ **Sin servidor**: No se envían datos a ningún servidor
- ✅ **Sin tracking**: No hay cookies de seguimiento
- ✅ **Encriptación**: WebAuthn + hash SHA-256 para contraseñas
- ⚠️ **Límite**: ~5-10MB por navegador (según el navegador)
- ⚠️ **Pérdida**: Si se limpian datos del navegador, se pierden los gastos

## 🌐 Compatibilidad

| Navegador | WebAuthn | Contraseña | Offline |
|-----------|----------|-----------|---------|
| Chrome 90+ | ✅ | ✅ | ✅ |
| Firefox 60+ | ✅ | ✅ | ✅ |
| Safari 15+ | ✅ | ✅ | ✅ |
| Edge 90+ | ✅ | ✅ | ✅ |

## 📱 Responsive Design

- ✅ Desktop (1024px+)
- ✅ Tablet (768px - 1024px)
- ✅ Móvil (< 768px)

## 🐛 Troubleshooting

### "App bloqueada" sin poder desbloquear
- Verificar que WebAuthn esté disponible en el navegador
- Asegurar que sea HTTPS o localhost
- Intentar con otra cuenta del dispositivo

### localStorage lleno
- Exportar datos a CSV antes de limpiar
- Usar navegador incógnito para nuevo espacio
- Limpiar datos del navegador (última opción)

### Contraseña olvidada
- No hay recuperación (es hash no reversible)
- Ir a Ajustes > Quitar contraseña (con WebAuthn)
- Configurar nueva contraseña

## 📞 Soporte

- Ver documentación en archivos `.md` del proyecto
- Revisar console del navegador (F12) para errores
- Comprobar que es HTTPS o localhost:puerto

## 📄 Licencia

Proyecto personal. Uso libre.

## 🎉 Versión Actual

- **Versión**: 1.0
- **Features**: Desbloqueo con contraseña en desktop
- **Estado**: ✅ Producción lista
- **Tests**: 15/15 pasando

---

**Última actualización**: Enero 2025
**Desarrollado con**: HTML, CSS, JavaScript, WebAuthn
