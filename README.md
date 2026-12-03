# Mis tickets

Aplicación web instalable en Android para registrar gastos con o sin foto de un ticket. Los gastos y las fotos se guardan en el almacenamiento del navegador del dispositivo, sin cuenta ni servidor propio. Borrar los datos del navegador o cambiar de dispositivo sin respaldo elimina los registros.

## Usar en Android

Publicá esta carpeta en un servidor HTTPS de archivos estáticos y abrí su dirección en Chrome en el teléfono. En el menú de Chrome elegí **Instalar aplicación** o **Agregar a pantalla principal**. Abrir el archivo directamente o usar una dirección HTTP común no permite instalarla correctamente; `localhost` es la excepción para pruebas en la computadora.

Elegí o fotografiá un ticket, pulsá **Leer datos del ticket** y revisá comercio, fecha e importe antes de guardarlo. La app realiza dos lecturas para mejorar el reconocimiento y avisa si faltan datos o los importes o fechas no coinciden. El reconocimiento puede equivocarse aunque no haya advertencias. También podés ingresar todo manualmente. El resumen corresponde al mes seleccionado y los importes no tienen una moneda asociada.

La lectura usa Tesseract.js en el dispositivo: requiere internet para descargar el lector y los datos de idioma desde servicios externos. La imagen no se envía a esos servicios. La aplicación ya abierta y sus funciones manuales pueden funcionar sin conexión después de la primera visita. El navegador puede eliminar datos locales si se limpian los datos del sitio o falta espacio; esta versión no incluye copias de seguridad.

## Pruebas

Con Node.js instalado, ejecutá `npm test`. Para probar la interfaz localmente, serví la carpeta con un servidor HTTP y abrí su dirección en `localhost`.
