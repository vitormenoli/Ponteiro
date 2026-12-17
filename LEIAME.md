# PONTEIRO: arquivos e publicação

## Arquivos

| Arquivo | O que é |
|---|---|
| `index.html`, `style.css`, `game.js` | O jogo (abre direto no navegador; o link principal do jogo) |
| `lancamento.html` | Página de lançamento com botão "JOGAR AGORA" |
| `icon.svg` | Ícone da aba |
| `og-image.png` | Imagem de prévia (1200×630) para quando o link é compartilhado |
| `ANUNCIO.md` | Textos do anúncio para o canal |

Sem dependências, sem backend, sem build. Basta enviar a pasta inteira para qualquer hospedagem estática.

## Depois de publicar (2 ajustes opcionais)

1. Em `index.html` e `lancamento.html`, troque `content="og-image.png"` pelo endereço completo da imagem (ex.: `https://seu-site/og-image.png`). Algumas redes só mostram a prévia com o endereço completo.
2. Em `game.js`, `CFG.SHARE_URL` pode receber o link do jogo. Se ficar vazio, o texto de "Copiar resultado" usa o endereço atual da página.

## Balanceamento

Todos os números ficam no início de `game.js`, no bloco `CFG`: velocidade inicial (150°/s), aceleração (+3,5% por acerto, até 420°/s), largura da zona (80°, −1,5° por acerto, mínimo 20°), tolerância do toque (40 ms, no máximo 8°), zona falsa (a partir do acerto 12, a cada 5) e dourada (a partir do 8, a cada 7).

Mudanças em relação à especificação:
- A tolerância de 40 ms tem um teto de 8° para a zona não ficar grande demais na velocidade máxima.
- A distância até a próxima zona considera um tempo mínimo de reação de 0,28 s. Na velocidade máxima, a zona nasce mais longe do que os 70° da especificação.
- A zona dourada e a zona falsa aparecem antes da zona real, no caminho do ponteiro. A dourada vale +5 e conta como acerto. Se o ponteiro passar por ela sem toque, o jogo segue.

## Recordes salvos (localStorage)

- `ponteiro_v1_best`: recorde do modo livre
- `ponteiro_v1_daily_AAAA-MM-DD`: recorde do Desafio do Dia
- `ponteiro_v1_daily_tries_AAAA-MM-DD`: número de tentativas no dia (aparece no texto copiado)

Sem backend, não existe ranking global. O jogador pode editar o próprio recorde no navegador, e não há antifraude.
