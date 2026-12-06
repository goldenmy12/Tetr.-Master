# TETR.LAB NX v2.0 — Nintendo Switch Homebrew (100% Offline)

Port nativo em **C++17 + `libnx` (Pad API moderna) + `SDL2` + `SDL2_ttf` + `SDL2_mixer`** — **100% offline** (zero YouTube, zero rede, zero HTTP/curl/sockets).

## Recursos Principais
- **100% Offline com Player de Música Local (`SDL2_mixer`):** lê automaticamente `.ogg`, `.mp3` e `.wav` de `sdmc:/switch/tetrio-nx/music/` com troca de faixa, **Shuffle (Fisher-Yates)** sem repetições e **volume da música separado do volume dos SFX** no menu, pausa e configurações. Se a pasta estiver vazia ou não existir, o jogo roda normalmente mantendo os SFX procedurais.
- **Efeitos Sonoros (SFX) Procedurais em Paralelo:** sintetizados em memória (PCM 44100 Hz Stereo via `SDL2_mixer`), com anti-spam para movimento rápido (`DAS`/`ARR` sem chiado) e escala pentatônica autêntica de Combos (`1..16` + Power Combos).
- **Mecânicas Competitivas Completas:** matriz `10×40`, `SRS+`, rotação `180°`, `T-Spin` (Mini/Single/Double/Triple), `All-Spins` (`L/J/S/Z/I-Spin`), `Back-to-Back`, `Combo (REN)`, `All Clear (Perfect Clear)`, `Garbage Queue` com cancelamento, `Board Bounce`, partículas e explosão de Top-Out.
- **Modos de Jogo:** `40 Lines`, `Blitz (2:00)`, **`VS Bot` (IA agressiva estilo VinceHD que faz T-Spin, L/J/S/Z/I-Spin e All Clear)**, **`Modo 99` (98 CPUs com 5 dificuldades e alvos)**, `Zen`, `Dojo four.lol` e `All Clear`, com **Ranking C- até SS**.
- **Fonte do Sistema do Switch:** carregada direto da memória compartilhada via `plInitialize(PlServiceType_User)` + `plGetSharedFontByType` + `SDL_RWFromMem` + `SDL2_ttf`.
- **Resolução e Performance:** 1280×720 (Portátil) com escala automática limpa para 1920×1080 (Dock) travado em 60 FPS (`SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC`).

## Estrutura de Pastas

```text
switch-port/
├── Makefile
├── README.md
├── source/
│   ├── types.hpp          # Constantes, modos, configurações, mapeamento de botões e FX
│   ├── srs.hpp            # Tabelas SRS+ (JLSTZ, peça I simétrica e 180°)
│   ├── ranking.hpp        # Avaliação de Rank (C- até SS) e Tetra Rating (TR)
│   ├── engine.hpp / .cpp  # Motor 10×40, All-Spins, B2B, Combo, Garbage, Dojo e Física FX
│   ├── bot.hpp / .cpp     # IA Agressiva (T-Spin, L/J/S/Z/I-Spin, 180° e All Clear 1/2-ply)
│   ├── royale99.hpp / .cpp# Simulação Modo 99 (98 CPUs, Badges, Alvos e K.O.s)
│   ├── audio.hpp / .cpp   # Player SD offline (SDL2_mixer) + SFX procedurais em paralelo
│   ├── storage.hpp / .cpp # Leitura/gravação de sdmc:/switch/tetrio-nx/save.cfg
│   ├── renderer.hpp / .cpp# Renderizador SDL2 720p/1080p + Fonte compartilhada do Switch
│   └── main.cpp           # Loop 60 FPS VSync + API moderna libnx PadState
└── tests/
    └── test_core.cpp      # Testes unitários C++17 (motor, SRS+, Bot AI, Modo 99, save.cfg)
```

## Compilação do `.nro` via Docker (`devkitpro/devkita64`)

Com o **Docker** aberto, entre na pasta `switch-port/` e execute o comando correspondente ao seu terminal:

**Windows (PowerShell):**
```powershell
docker run --rm -v "${PWD}:/project" -w /project devkitpro/devkita64 bash -c "dkp-pacman -Syu --noconfirm switch-sdl2 switch-sdl2_ttf switch-sdl2_mixer && make clean && make -j4"
```

**Windows (Prompt de Comando / CMD):**
```cmd
docker run --rm -v "%cd%:/project" -w /project devkitpro/devkita64 bash -c "dkp-pacman -Syu --noconfirm switch-sdl2 switch-sdl2_ttf switch-sdl2_mixer && make clean && make -j4"
```

**Linux / macOS:**
```bash
docker run --rm -v "$(pwd):/project" -w /project devkitpro/devkita64 bash -c "dkp-pacman -Syu --noconfirm switch-sdl2 switch-sdl2_ttf switch-sdl2_mixer && make clean && make -j4"
```

Ao finalizar, o arquivo **`tetrio-nx.nro`** será gerado dentro da pasta `switch-port/`.

## Instalação no Nintendo Switch (Cartão SD)

1. Copie o `.nro` para:
   ```text
   sdmc:/switch/tetrio-nx/tetrio-nx.nro
   ```
2. *(Opcional)* Coloque suas músicas offline (`.mp3`, `.ogg` ou `.wav`) em:
   ```text
   sdmc:/switch/tetrio-nx/music/
   ```
3. Configurações (`DAS`, `ARR`, `SDF`, mapeamento de botões, volumes separados de SFX e Música, Shuffle) e recordes são salvos automaticamente em:
   ```text
   sdmc:/switch/tetrio-nx/save.cfg
   ```

## Controles Padrão (Todos Customizáveis em Configurações)

| Ação | Botão Padrão |
| :--- | :--- |
| Mover Esquerda / Direita (`DAS`/`ARR`) | D-Pad Esquerda / Direita |
| Soft Drop (`SDF` até Infinito) | D-Pad Baixo |
| Hard Drop | D-Pad Cima |
| Girar Horário (`CW`) | **A** |
| Girar Anti-horário (`CCW`) | **B** |
| Rotação `180°` (`SRS+`) | **X** ou **Y** |
| Hold | **L / R / ZL / ZR** |
| Reinício Rápido | **Minus (`-`)** |
| Pausa / Música / Configurações / Sair | **Plus (`+`)** |
| Trocar Faixa / Shuffle / Pausar Música (Menu) | **L / R** · **X** · **Y** |
| Trocar Alvo (Modo 99) ou Drill (Dojo) | **ZL / ZR** |
