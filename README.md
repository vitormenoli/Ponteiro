# PONTEIRO

- **Página de lançamento:** https://vitormenoli.github.io/Ponteiro/lancamento
- **Jogar agora:** https://vitormenoli.github.io/Ponteiro/

Jogo de um toque para navegador. Um ponteiro gira em um anel: toque quando ele estiver na zona brilhante. Cada acerto inverte o giro e acelera. Errou, acabou.

## Como jogar

- **Celular:** toque em qualquer lugar da tela.
- **PC:** clique, Espaço ou Enter.
- Acerto normal vale +1, acerto no centro da zona (perfeito) vale +2 e, a partir do terceiro perfeito seguido, +3.
- Zona dourada (★) vale +5 e é opcional. Zona falsa (✕, tracejada) encerra a partida se for tocada.
- **Desafio do Dia:** a mesma sequência para todos os jogadores, gerada pela data. Use "Copiar resultado" para comparar placares.

O recorde fica salvo no navegador do jogador (`localStorage`). Não há ranking global.

## Como rodar

Não há build nem dependências. Abra `index.html` no navegador ou publique a pasta em qualquer hospedagem estática.

- `index.html`, `style.css`, `game.js`: o jogo
- `lancamento.html`: página de lançamento
- `LEIAME.md`: notas de publicação e de balanceamento
