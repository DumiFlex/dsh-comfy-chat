<p align="center"><img src="https://raw.githubusercontent.com/DumiFlex/dsh-comfy-chat/main/icon.svg" width="72" alt=""></p>
<h1 align="center">dsh-comfy-chat</h1>
<p align="center">Cree, elija, amplíe y edite imágenes con su propio ComfyUI,<br>directamente en el chat de <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>.</p>
<p align="center"><a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/README.md">English</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/zh/README.md">中文</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ja/README.md">日本語</a> · <b>Español</b> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/fr/README.md">Français</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/de/README.md">Deutsch</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ru/README.md">Русский</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/pt/README.md">Português</a></p>

> Versión temprana, aún no está en npm. Vea [qué se ha probado](#qué-se-ha-probado).

## Instalación

Necesita un [ComfyUI](https://github.com/comfyanonymous/ComfyUI) en marcha con al menos un modelo de imágenes.

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-comfy-chat
```

Mientras no esté en npm, clone este repositorio, ejecute `npm install` e indique la ruta de la carpeta en lugar del nombre. Reinicie DSH, abra **Complementos > Comfy Chat** y compruebe la dirección de ComfyUI. La página indica enseguida si está conectado.

## Uso

Pida una imagen en el chat: *«cuatro versiones de un zorro en la nieve, formato ancho»*.

- **Las imágenes aparecen debajo de la respuesta** y van tomando forma mientras ComfyUI trabaja. Mientras tanto, el chat queda libre. Haga clic en una que aún se esté creando para cancelar solo esa.
- **Haga clic en las imágenes para seleccionarlas.** Una barra encima del cuadro de mensaje ofrece entonces **Ampliar**, **Variantes** y **Editar**. Se ejecutan directamente en ComfyUI, sin esperar al modelo del chat ni gastar sus tokens.
- **El botón de ajustes del cuadro de mensaje** vale para las imágenes nuevas de este chat: formato, cantidad y modelo. **Primero borradores** las crea pequeñas y rápidas; seleccione las buenas y pulse **Terminar**. Con **Mostrarme antes el prompt** no se ejecuta nada hasta que lo haya leído, y puede cambiarlo.
- **Combinar** crea una imagen nueva a partir de las seleccionadas: *«la persona de la imagen 3 lleva el abrigo de la imagen 5»*. Hace falta un modelo de edición.
- **Estilos y personajes:** guarde palabras y un LoRA con un nombre en los ajustes, o guarde una imagen como personaje en la barra lateral. Después pida *«Mia en la playa, pintura al óleo»*, o elíjalos con el botón de ajustes para todo el chat.
- **El menú … de cada imagen** ofrece más: otras imágenes parecidas, comparar con otra, copiar la imagen o su prompt, descargarla y ocultarla. En la barra lateral también puede cambiar el prompt y volver a ejecutarlo.
- **O simplemente dígalo:** *«haz más grandes la 2 y la 3»*, *«esta, pero de noche»*. El modelo del chat conoce los números y lo que ha seleccionado. También puede pedir varias imágenes distintas de una vez: *«un zorro, un gato y un búho, una imagen de cada uno»*.
- **Editar** abre la imagen junto al chat. Describa el cambio para toda la imagen o pinte sobre una zona: todo lo que queda fuera de la marca permanece exactamente como estaba. Puede volver a cualquiera de las versiones. En una zona marcada, elija si quiere cambiar lo que hay o añadir algo nuevo. Marque con el pincel, el rectángulo o el lazo, quite partes de la marca, y acerque la imagen o ábrala en grande para los detalles pequeños.
- **Arreglos listos para usar** en la barra lateral: dé **Más espacio** a una imagen, quite el fondo, o marque una cara o una mano que salió mal y pulse **Reparar esta parte**. Para marcar algo, haga clic en ello o escriba su nombre. Cada uno aparece cuando ComfyUI tiene el modelo necesario: un modelo de edición, uno para quitar fondos como BiRefNet, o SAM 3.
- **Sus propias imágenes también sirven.** Adjunte una y diga qué hay que hacer con ella.
- **Abrir una imagen**, en el botón de ajustes del cuadro de mensaje: elija un archivo de su ordenador. Si la hizo ComfyUI, la imagen trae su propio flujo de trabajo, así que puede crear más parecidas o cambiar su prompt.
- **Imágenes**, en la barra lateral izquierda, muestra las imágenes terminadas de todos sus chats, día a día. Puede buscarlas, volver a su chat, descargarlas o eliminarlas. Al eliminarlas también se borran los archivos, así que ComfyUI debe ejecutarse en el mismo ordenador que DSH. Seleccione imágenes sueltas, un día entero o todas; con la tecla Mayús pulsada selecciona todo lo que hay en medio.

El modelo del chat no ve las imágenes a menos que se lo pida, porque cada una ocupa parte de su contexto. Puede cambiarlo a siempre o nunca.

## Sus flujos de trabajo

Sin configurar nada, el complemento usa el primer checkpoint que tenga ComfyUI. Para obtener mejores resultados, elija sus propios flujos de trabajo para imágenes nuevas, edición, ampliación y variantes. Los flujos guardados en ComfyUI aparecen solos en la lista, también los que tienen subgrafos, y puede importar archivos de flujo de trabajo.

El complemento encuentra por sí solo el prompt, el prompt negativo, el tamaño, la semilla y la imagen de origen. Un prompt que rellena wildcards también funciona: pida que se ejecute el flujo de trabajo con su propio prompt. En **Configurar un flujo de trabajo** puede corregirlo, elegir qué otros valores puede cambiar el modelo del chat (por defecto, los pasos y la guía) y dejarle una nota, como «bueno para retratos, escribir prompts cortos». Ahí también puede indicar si su modelo prefiere etiquetas o frases, y con qué palabras empieza cada imagen o cuáles evita. El modelo del chat lee todo esto antes de escribir el primer prompt.

**Varios modelos para un flujo de trabajo:** marque los que encajan en **Configurar un flujo de trabajo**, elija el habitual y añada una nota como «anime». Después pida *«el modelo de anime»* o *«lo mismo con cada modelo»* para verlos uno junto a otro. El modelo del chat solo puede usar los modelos marcados, porque un modelo de otra familia falla en el mismo flujo de trabajo.

**Las demás imágenes guardadas en un flujo de edición** se sustituyen por la que está editando, para que nadie se cuele en el resultado. Si una segunda imagen debe quedarse, elija cuál se sustituye en **Configurar un flujo de trabajo**.

Los flujos de trabajo que necesitan un archivo de modelo que usted no tiene no se ofrecen al modelo del chat, al que se le indica qué archivo falta.

**La edición funciona mejor con un modelo de edición**, que sigue instrucciones como «pinta la pared de azul». Si no elige un flujo de trabajo para editar, el complemento mira qué tiene su ComfyUI:

| Modelo de edición | Archivos que necesita en ComfyUI |
|---|---|
| FLUX 3 Klein (primera opción) | el modelo destilado, el codificador de texto Qwen3-VL 4B y el VAE de FLUX.2 |
| Qwen Image Edit 2511 | el modelo, el codificador de texto Qwen2.5-VL 7B y el VAE de Qwen Image; mucho más rápido con la LoRA Lightning de 4 pasos |

Nunca descarga nada. Sin un juego completo, repinta la imagen a partir de una descripción con el modelo que la creó. Eso va bien para un ambiente nuevo, y mal para «lo mismo, pero con la pared azul». Las zonas marcadas siguen la misma regla, y solo cambia lo que ha marcado.

## Configuración

| Ajuste | Valor habitual | |
|---|---|---|
| Dirección | `http://127.0.0.1:8188` | Vista desde el ordenador en el que se ejecuta DSH |
| Nombre de la clave de API | vacío | Nombre de una credencial de DSH o de una variable de entorno, para un ComfyUI con inicio de sesión |
| Imágenes nuevas, Editar, Ampliar, Variantes | automático | Qué flujo de trabajo ejecuta cada uno. Para editar, automático significa un modelo de edición si tiene uno |
| Imágenes por solicitud | 4 | Cuando no dice cuántas |
| Primero borradores | desactivado | Las imágenes nuevas empiezan pequeñas y rápidas, para terminarlas después |
| Mostrarme antes el prompt | desactivado | No se ejecuta nada hasta que usted lo acepte |
| Mostrar las imágenes al modelo del chat | cuando lo pida | O siempre, o nunca |
| Vista previa en directo | activado | |
| Avisarme cuando las imágenes estén listas | desactivado | Un aviso del navegador o del ordenador mientras hace otra cosa |

## Conviene saber

- El navegador nunca habla con ComfyUI. DSH recoge las imágenes, así que ComfyUI no necesita opciones de inicio especiales, y la dirección y la clave se quedan del lado de DSH.
- Las imágenes se guardan en `dsh-comfy-chat`, dentro de la carpeta de salida de ComfyUI, sea cual sea la carpeta que use el flujo de trabajo en ComfyUI. Si las borra de allí, el chat ya no puede mostrarlas.
- El complemento solo lee imágenes adjuntas en DSH o situadas dentro de la carpeta del chat.
- No toca los adjuntos ni los borradores de DSH y está hecho para funcionar junto a [Clean Paste](https://github.com/DumiFlex/dsh-clean-paste), Claude style y better sidebar.
- Con [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (posterior a 1.2.1), sus mascotas se ponen sobre la barra con las imágenes elegidas en vez de delante, y una pinta un cuadro cuando las suyas están listas. También reciben una boina, una cámara y una galleta paleta. Se puede desactivar en sus ajustes, en Mascotas.
- Habla los ocho idiomas de DSH y sigue su ajuste de idioma. Lo que comunica un nodo de ComfyUI se queda en las palabras de ese nodo.
- Por ahora solo imágenes: ni vídeo ni audio.

## Qué se ha probado

En el navegador, siempre con Clean Paste, Claude style y better sidebar activados:

- En Windows con DSH 0.3.0-rc.3, ComfyUI 0.49.0, modelos de imágenes reales y Claude como modelo del chat: crear, ampliar, variar y editar imágenes, zonas marcadas, varios modelos uno junto a otro, cancelar y reiniciar DSH.
- En Linux con DSH 0.3.0-rc.4, ComfyUI 0.50.0 y sustitutos para ambos modelos: lo mismo, y dos de los flujos de ejemplo de [Wildcard Pipeline](https://github.com/DumiFlex/ComfyUI-Wildcard-Pipeline).

En la app de escritorio de DSH en Windows, con los mismos modelos reales: crear, ampliar, variar y editar imágenes, una zona marcada, la página de configuración, un pegado con Clean Paste y recargar.

## Desarrollo

`npm install`; después, `npm run check` compila, comprueba los tipos y ejecuta las pruebas. El trabajo se hace en `dev`; los títulos de los pull requests siguen los [Conventional Commits](https://www.conventionalcommits.org), y fusionar `dev` en `main` prepara una versión. El diseño se describe en la [documentación](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/superpowers/specs/2026-12-25-dsh-comfy-chat-design.md), en inglés.

Inspirado en [dsh-comfyui](https://github.com/fandc520/dsh-comfyui). [Licencia MIT](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/LICENSE).
