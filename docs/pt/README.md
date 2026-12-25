<p align="center"><img src="https://raw.githubusercontent.com/DumiFlex/dsh-comfy-chat/main/icon.svg" width="72" alt=""></p>
<h1 align="center">dsh-comfy-chat</h1>
<p align="center">Crie, escolha, amplie e edite imagens com o seu próprio ComfyUI,<br>direto no chat do <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>.</p>
<p align="center"><a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/README.md">English</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/zh/README.md">中文</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ja/README.md">日本語</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/es/README.md">Español</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/fr/README.md">Français</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/de/README.md">Deutsch</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ru/README.md">Русский</a> · <b>Português</b></p>

> Versão inicial, ainda não está no npm. Veja [o que foi testado](#o-que-foi-testado).

## Instalação

Você precisa de um [ComfyUI](https://github.com/comfyanonymous/ComfyUI) em execução com pelo menos um modelo de imagens.

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-comfy-chat
```

Enquanto não estiver no npm, clone este repositório, execute `npm install` e informe o caminho da pasta no lugar do nome. Reinicie o DSH, abra **Plug-ins > Comfy Chat** e verifique o endereço do ComfyUI. A página mostra na hora se ele está conectado.

## Como usar

Peça uma imagem no chat: *“quatro versões de uma raposa na neve, formato largo”*.

- **As imagens aparecem embaixo da resposta** e tomam forma enquanto o ComfyUI trabalha. Nesse meio-tempo, o chat fica livre. Clique em uma que ainda está sendo criada para cancelar só essa.
- **Clique nas imagens para selecioná-las.** Uma barra acima da caixa de mensagem oferece então **Ampliar**, **Variações** e **Editar**. Elas rodam direto no ComfyUI, sem esperar pelo modelo do chat nem gastar os tokens dele.
- **O botão de configurações da caixa de mensagem** vale para as novas imagens deste chat: formato, quantidade e modelo. **Rascunhos primeiro** cria imagens pequenas e rápidas; selecione as boas e clique em **Finalizar**. Com **Mostrar o prompt antes**, nada é executado até você lê-lo, e você pode alterá-lo.
- **Combinar** cria uma nova imagem a partir das selecionadas: *"a pessoa da imagem 3 usa o casaco da imagem 5"*. Isso precisa de um modelo de edição.
- **Estilos e personagens:** salve palavras e um LoRA com um nome nas configurações, ou guarde uma imagem como personagem na barra lateral. Depois peça *"Mia na praia, pintura a óleo"*, ou escolha-os com o botão de configurações para todo o chat.
- **O menu … de cada imagem** oferece mais: outras imagens parecidas, comparar com outra, copiar a imagem ou o prompt, baixar e ocultar. Na barra lateral você também pode mudar o prompt e executar de novo.
- **Ou simplesmente diga:** *“aumente a 2 e a 3”*, *“esta, mas à noite”*. O modelo do chat conhece os números e o que você selecionou. Também dá para pedir várias imagens diferentes de uma vez: *“uma raposa, um gato e uma coruja, uma imagem de cada”*.
- **Editar** abre a imagem ao lado do chat. Descreva a mudança para a imagem toda ou pinte sobre uma área: tudo fora da sua marca fica exatamente como estava. Você pode voltar a qualquer versão. Em uma área marcada, você escolhe entre mudar o que está ali ou adicionar algo novo. Marque com o pincel, o retângulo ou o laço, tire partes da marca, e amplie a imagem ou abra-a em tamanho grande para detalhes pequenos.
- **Correções prontas** na barra lateral: dê **Mais espaço** a uma imagem, remova o fundo, ou marque um rosto ou uma mão que saiu errado e clique em **Reparar esta parte**. Para marcar algo, clique nele ou escreva o nome. Cada uma aparece quando o ComfyUI tem o modelo necessário: um modelo de edição, um de remoção de fundo como BiRefNet, ou SAM 3.
- **Suas próprias imagens também funcionam.** Anexe uma e diga o que deve acontecer com ela.
- **Abrir uma imagem**, no botão de configurações da caixa de mensagem: escolha um arquivo do seu computador. Se foi feita pelo ComfyUI, a imagem traz o próprio fluxo de trabalho, então dá para criar outras parecidas ou mudar o prompt.
- **Imagens**, na barra lateral esquerda, mostra as imagens prontas de todos os seus chats, dia a dia. Você pode pesquisá-las, voltar ao chat delas, baixá-las ou excluí-las. A exclusão também apaga os arquivos, por isso o ComfyUI precisa rodar no mesmo computador que o DSH. Selecione imagens avulsas, um dia inteiro ou todas; com Shift pressionado, você seleciona tudo o que está no meio.

O modelo do chat só vê as imagens se você pedir, porque cada uma ocupa parte do contexto dele. Você pode mudar isso para sempre ou nunca.

## Seus fluxos de trabalho

Sem configurar nada, o plug-in usa o primeiro checkpoint que o ComfyUI tiver. Para resultados melhores, escolha seus próprios fluxos de trabalho para novas imagens, edição, ampliação e variações. Os fluxos salvos no ComfyUI aparecem sozinhos na lista, inclusive os que têm subgrafos, e você pode importar arquivos de fluxo de trabalho.

O plug-in encontra sozinho o prompt, o prompt negativo, o tamanho, a seed e a imagem de origem. Um prompt que preenche wildcards também funciona: peça para executar o fluxo de trabalho com o próprio prompt dele. Em **Configurar um fluxo de trabalho** você pode corrigir isso, escolher quais outros valores o modelo do chat pode mudar (por padrão, passos e guidance) e deixar uma nota para ele, como “bom para retratos, escrever prompts curtos”. Lá você também define se o modelo dele quer tags ou frases, e com quais palavras cada imagem começa ou o que ela evita. O modelo do chat lê tudo isso antes de escrever o primeiro prompt.

**Vários modelos para um fluxo de trabalho:** marque os que servem em **Configurar um fluxo de trabalho**, escolha o habitual e acrescente uma nota como “anime”. Depois peça *“o modelo de anime”* ou *“o mesmo com cada modelo”* para vê-los lado a lado. O modelo do chat só pode usar os modelos marcados, porque um modelo de outra família falha no mesmo fluxo de trabalho.

**As outras imagens salvas em um fluxo de edição** são trocadas pela que você está editando, para que ninguém entre por engano no resultado. Se uma segunda imagem deve ficar, escolha qual será trocada em **Configurar um fluxo de trabalho**.

Fluxos de trabalho que precisam de um arquivo de modelo que você não tem não são oferecidos ao modelo do chat, que é informado de qual arquivo falta.

**A edição funciona melhor com um modelo de edição**, que segue instruções como “pinte a parede de azul”. Se você não escolher um fluxo de trabalho para editar, o plug-in verifica o que o seu ComfyUI tem:

| Modelo de edição | Arquivos necessários no ComfyUI |
|---|---|
| FLUX 3 Klein (primeira opção) | o modelo destilado, o codificador de texto Qwen3-VL 4B e o VAE do FLUX.2 |
| Qwen Image Edit 2511 | o modelo, o codificador de texto Qwen2.5-VL 7B e o VAE do Qwen Image; muito mais rápido com a LoRA Lightning de 4 passos |

Ele nunca baixa nada. Sem um conjunto completo, repinta a imagem a partir de uma descrição com o modelo que a criou. Isso serve para um novo clima, e vai mal em “o mesmo, mas com a parede azul”. As áreas marcadas seguem a mesma regra, e só muda o que você marcou.

## Configurações

| Configuração | Valor habitual | |
|---|---|---|
| Endereço | `http://127.0.0.1:8188` | Visto do computador em que o DSH roda |
| Nome da chave de API | vazio | Nome de uma credencial do DSH ou de uma variável de ambiente, para um ComfyUI com login |
| Novas imagens, Editar, Ampliar, Variações | automático | Qual fluxo de trabalho cada um executa. Na edição, automático significa um modelo de edição, se você tiver um |
| Imagens por pedido | 4 | Quando você não diz quantas |
| Rascunhos primeiro | desligado | As novas imagens começam pequenas e rápidas, para finalizar depois |
| Mostrar o prompt antes | desligado | Nada é executado até você aceitar |
| Mostrar as imagens ao modelo do chat | quando você pedir | Ou sempre, ou nunca |
| Prévias ao vivo | ativado | |
| Avisar quando as imagens estiverem prontas | desligado | Um aviso do navegador ou do computador enquanto você faz outra coisa |

## Bom saber

- O navegador nunca fala com o ComfyUI. O DSH busca as imagens, então o ComfyUI não precisa de opções de inicialização especiais, e o endereço e a chave ficam do lado do DSH.
- As imagens são salvas em `dsh-comfy-chat`, na pasta de saída do ComfyUI, seja qual for a pasta que o fluxo de trabalho usa no ComfyUI. Se você as apagar de lá, o chat não consegue mais mostrá-las.
- O plug-in só lê imagens anexadas no DSH ou que estejam na pasta do chat.
- Ele não mexe nos anexos nem nos rascunhos do DSH e foi feito para funcionar ao lado do [Clean Paste](https://github.com/DumiFlex/dsh-clean-paste), do Claude style e do better sidebar.
- Com o [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (mais novo que a 1.2.1), seus mascotes ficam em cima da barra com as imagens escolhidas, e não na frente dela, e um deles pinta um quadro quando as suas ficam prontas. Eles também ganham uma boina, uma câmera e um biscoito paleta. Dá para desativar nas configurações deles, em Mascotes.
- Ele fala os oito idiomas do DSH e segue a configuração de idioma dele. O que um nó do ComfyUI informa continua nas palavras desse nó.
- Por enquanto só imagens: sem vídeo nem áudio.

## O que foi testado

No navegador, sempre com Clean Paste, Claude style e better sidebar ativados:

- No Windows com DSH 0.3.0-rc.3, ComfyUI 0.49.0, modelos de imagens reais e o Claude como modelo do chat: criar, ampliar, variar e editar imagens, áreas marcadas, vários modelos lado a lado, cancelar e reiniciar o DSH.
- No Linux com DSH 0.3.0-rc.4, ComfyUI 0.50.0 e substitutos para os dois modelos: o mesmo, e dois dos fluxos de exemplo do [Wildcard Pipeline](https://github.com/DumiFlex/ComfyUI-Wildcard-Pipeline).

No app do DSH para Windows, com os mesmos modelos reais: criar, ampliar, variar e editar imagens, uma área marcada, a página de configurações, uma colagem com o Clean Paste e recarregar.

## Desenvolvimento

`npm install`; depois, `npm run check` compila, verifica os tipos e roda os testes. O trabalho acontece em `dev`; os títulos dos pull requests seguem os [Conventional Commits](https://www.conventionalcommits.org), e fazer o merge de `dev` em `main` prepara uma versão. O projeto está descrito na [documentação](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/superpowers/specs/2026-12-25-dsh-comfy-chat-design.md), em inglês.

Inspirado no [dsh-comfyui](https://github.com/fandc520/dsh-comfyui). [Licença MIT](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/LICENSE).
