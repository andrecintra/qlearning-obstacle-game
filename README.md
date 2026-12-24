# Q-Learning Studio 2D

Simulação interativa de **Aprendizado por Reforço (Q-Learning)** rodando **100% no navegador** (HTML5 Canvas + JavaScript ES Modules, **zero servidor e zero custo**).

🔗 **Demo ao vivo:** https://andrecintra.github.io/qlearning-obstacle-game/

## Recursos

- **🤖 Modo Q-Learning:** acompanhe o agente aprendendo a vencer a fase em tempo real (com modo rápido *headless* e modo visual quadro a quadro).
- **🎮 Modo Jogar (Humano):** jogue o mesmo nível usando o teclado (`←` `→` / `A` `D`, `↑` / `Espaço` / `W`, `R`) ou botões touch no celular.
- **🛠️ Editor de Níveis:** monte fases com obstáculos, armadilhas de espinhos, buracos (abismos) e plataformas elevadas — ou teste os 4 presets prontos (`Nível 1` a `Nível 4`) e coloque a IA para treinar neles.
- **Painel de Hiperparâmetros (ao vivo):** ajuste `α`, `γ`, `ε₀`, decaimento de `ε`, total de épocas, velocidade visual (FPS), *Reward Shaping* (`ON/OFF`) e visualização da política (`Setas Q`).
- **Observabilidade completa:**
  - Curva de aprendizado (recompensa por época, média móvel de 20 e linha de `ε`).
  - Raio-X da Tabela Q `Q(s, a)` em tempo real para o estado atual (`120` estados × `6` ações).
  - Mapa de política (`→`, `↗`, `←`, `↑`) diretamente sobre o chão e plataformas.
  - Diagnóstico das últimas 30 épocas (barra de desfechos: *Vitória / Armadilha / Abismo / Timeout*), Erro TD médio (`|δ|`) e eficiência da rota.

## Executar localmente

```bash
python3 -m http.server 8000
```

Depois abra `http://localhost:8000`.

## Arquitetura

- `index.html` — estrutura da interface (Dark Fluent) e guia dos hiperparâmetros
- `style.css` — layout responsivo (desktop e mobile)
- `engine.js` — motor de física determinístico e presets de nível
- `qlearning.js` — agente tabular de Q-Learning (`Float64Array`, PRNG `mulberry32`)
- `renderer.js` — renderizador 2D em HTML5 Canvas, política visual e gráfico HD
- `app.js` — controlador de modos, editor e loop `requestAnimationFrame`

## Contato

- **André Cintra** — [Conectar no LinkedIn](https://www.linkedin.com/in/andrefelipecintra/)
