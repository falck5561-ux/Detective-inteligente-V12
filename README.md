# Clue Notes V14

Aplicación completa, inteligente y responsiva para registrar partidas de Clue y convertir cada turno en evidencia útil.

## Qué mejora V14

- Motor de deducción ampliado: usa respuestas, negaciones, cartas vistas, tamaño de las manos y capacidad restante de cada jugador.
- Las cartas de tu mano se descartan automáticamente y nunca pueden quedar marcadas como parte del sobre.
- Recomendación de pregunta basada en valor informativo y probabilidad del sobre.
- Medidor de calidad antes de guardar cada sugerencia.
- Asistente del caso con prioridades, contradicciones y acciones recomendadas.
- Búsqueda instantánea de cartas por nombre o categoría.
- Certeza por categoría, posibles propietarios, fuentes de deducción y nivel detective.
- Interfaz premium adaptada para computadora, tablet, celular y orientación horizontal.
- Guardado local, deshacer/rehacer, respaldos JSON y funcionamiento sin conexión.

## Nombres incluidos

- Sospechosos: Srta. Escarlata, Coronel Mostaza, Sra. Blanco, Reverendo Verde, Sra. Marlene y Profesor Moradillo.
- Armas: Candelabro, Daga, Tubería de plomo, Revólver, Soga y Llave inglesa.
- Habitaciones: Cocina, Salón de baile, Pasillo, Comedor, Sala de billar, Biblioteca, Sala, Terraza y Estudio.

## Ejecutar

```powershell
npm install
npm run dev
```

También puedes abrir `INICIAR_WINDOWS.bat`. Requiere Node.js 18 o superior.

## Probar desde celular o tablet

Conecta ambos dispositivos a la misma red y abre la dirección `Network` que muestra el servidor. El servidor local escucha en todas las interfaces disponibles.

## Validar

```powershell
npm run check
```

## Subir al repositorio actual

```powershell
git init
git add .
git commit -m "feat: Clue Notes V14 inteligente y responsive"
git branch -M main
git remote add origin https://github.com/falck5561-ux/Clue-Notes-v12.git
git push -u origin main
```

Si `origin` ya existe, usa `git remote set-url origin` con la misma dirección.
