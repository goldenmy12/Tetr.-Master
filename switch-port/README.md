# TETR.LAB NX v3.0 — Nintendo Switch Homebrew (100% Offline · TETR.IO Season 2 Edition)

Port nativo em **C++17 + `libnx` (Pad / Touch / HD Rumble API moderna) + `SDL2` + `SDL2_ttf` + `SDL2_mixer`** — **100% offline** (zero rede, zero HTTP/curl, zero sockets).

## Novidades da v3.0 (Fidelidade 1:1 ao Manual Oficial TETR.IO Season 2)
- **Handling Competitivo em Frames (`60 Hz` + `ms`):**
  - Primeiro passo de auto-repeat disparado **exatamente em `DAS`** (sem atraso `+1 ARR`).
  - **`DCD` (*DAS Cut Delay*):** pausa configurável (`0..20F`, padrão `1.0F / 17ms`) ao girar ou spawnar peça com `DAS` carregado.
  - **Prevent Accidental Hard Drops:** janela de proteção (`6F / 100ms`) após *auto-lock* de gravidade.
  - **Cancel DAS on Direction Change** e opção **7-Bag Stride** (evita `S/Z/O` na 1ª peça).
- **Spins `All-Mini+`, `SRS+` 180° & Finesse 2-Step Exata:**
  - Checagem *Immobile* nas **4 direções** (`x±1`, `y±1`), `180° T-Spin` preservando dano integral de `T-Spin`, regra oficial **`All-Mini+`** (com alternância para `All-Spin` ou `T-Spin Only`), *Clutch Clear* salvando *block-outs* e cálculo exato de **Finesse 2-step** com simetria `I/S/Z`.
- **Combate Season 2 Completo:**
  - **Multiplicador de Combo** $\lfloor (\text{base} + \text{b2b}) \times (1 + 0.25 \times \text{combo}) \rfloor$ + curva logarítmica para combos de Singles.
  - **B2B Surge Charging (`B2B ×4+`):** armazena energia e dispara rajada tripla com feixes luminosos (*Attack Beams*) + `fire.ogg` / `thunder.ogg` ao quebrar a sequência.
  - **All Clear S2 (`+5 ATK` e mantém/incrementa B2B)**, *Garbage Special Bonus* (`+1`) e defesa *Opener Phase* nas primeiras 14 peças.
  - **Garbage Travel Delay (`20F / 333ms`) & *Change-on-Attack*:** medidor lateral de 2 estágios (âmbar em trânsito → vermelho ativo + linha do *Garbage Cap* de 8 linhas).
- **Novos Modos Offline & 18 Ranks (`D` até `X+`):**
  - **Zenith Tower (*Quick Play S2*):** escalada dos **10 Andares** (`0m` *Hall of Beginnings* até `1650m+` *Platform of the Gods*), *Climb Speed*, *Fatigue* progressiva a partir de `8:00` e **8 Tarot Mods** (*Expert, No Hold, Messier, Gravity, Volatile, Double Hole, Invisible, All-Spin*).
  - **Duelo Local 2 Jogadores (`P1 vs P2`):** 1v1 offline na mesma tela usando 2 Pro Controllers ou par de Joy-Cons na horizontal!
  - **Blitz 100% fiel ao manual** (escada `3, 5, 7, 9...` linhas/nível até `20G` no nível 14, pontuando no novo nível) e escada oficial de **18 Ranks (`D, D+, C- .. SS, U, X, X+`)**.
- **Hardware Nativo do Nintendo Switch:**
  - **HD Rumble (`libnx` Vibration API)** calibrado (`0..100%`) para Hard Drop, Spin Slot, Quad/Surge, Garbage e Top-Out.
  - **Tela de Toque Capacitiva** nos menus, sliders e seleção de Tarot Mods / Dificuldades no modo portátil.
  - **Analógico Esquerdo opcional** na partida com *deadzone* angular estrita (sem *Hard Drop* acidental) e suporte a `SL`/`SR` em Joy-Con único.
  - **Player de Música SD Offline + RomFS SFX:** lê `.ogg`, `.mp3` e `.wav` de `sdmc:/switch/tetrio-nx/music/` com *Shuffle* Fisher-Yates e volumes independentes.

## Estrutura de Pastas

```text
switch-port/
├── Makefile
├── README.md
├── source/
│   ├── types.hpp          # Constantes S2, modos (Zenith, 2P), Tarot Mods, Handling e FX
│   ├── srs.hpp            # Tabelas SRS+ (JLSTZ, peça I simétrica e kicks 180° oficiais)
│   ├── ranking.hpp        # Escada completa de 18 Ranks (D até X+) e Tetra Rating (TR)
│   ├── engine.hpp / .cpp  # Motor 10×40 S2, All-Mini+, B2B Surge, Garbage Travel, Finesse & Zenith
│   ├── bot.hpp / .cpp     # IA Agressiva VinceHD (Beam Search 3-ply, BFS Spins e All Clear)
│   ├── royale99.hpp / .cpp# Simulação Modo 99 (98 CPUs, Badges, Alvos e K.O.s)
│   ├── audio.hpp / .cpp   # Player SD offline (SDL2_mixer) + RomFS OGG + síntese WAV
│   ├── rumble.hpp         # Controle nativo de HD Rumble (Handheld, Pro, Dual/Single Joy-Con)
│   ├── storage.hpp / .cpp # Persistência 100% local em sdmc:/switch/tetrio-nx/save.cfg
│   ├── renderer.hpp / .cpp# Renderizador SDL2 720p/1080p + Attack Beams + HUD Zenith/2P
│   └── main.cpp           # Loop 60 FPS VSync + Handling DAS/ARR/DCD + 2P + Touch Screen
└── tests/
    └── test_core.cpp      # Suíte de testes C++17 (SRS+, Spins S2, Surge, Travel 20F, Finesse, Zenith)
```

## Opção A — Compilação Direta no Windows via MSYS2 (Sem Docker)

Abra o terminal **MSYS2** (`MSYS2 MSYS` ou `devkitPro MSYS2`).

### 1. Se o seu MSYS2 for o padrão (`C:\msys64`) e ainda NÃO tiver o `devkitPro`
Rode estes comandos **uma única vez** no terminal do MSYS2 para adicionar os repositórios oficiais do `devkitPro`:

```bash
pacman-key --init
pacman-key --recv BC26F752D25B92CE272E0F44F7FD5492264BB9D0 --keyserver keyserver.ubuntu.com
pacman-key --lsign BC26F752D25B92CE272E0F44F7FD5492264BB9D0
pacman -U --noconfirm https://pkg.devkitpro.org/devkitpro-keyring.pkg.tar.zst || pacman -U --noconfirm https://pkg.devkitpro.org/devkitpro-keyring.pkg.tar.xz

cat << 'EOF' >> /etc/pacman.conf

[dkp-libs]
Server = https://pkg.devkitpro.org/packages

[dkp-windows]
Server = https://pkg.devkitpro.org/packages/windows/$arch/
EOF

pacman -Sy
```

*(Se você instalou o MSYS2 pelo instalador do **devkitPro** em `C:\devkitPro\msys2`, pule direto para o passo 2!)*

### 2. Instale os pacotes do Switch e compile o `.nro`
Ainda no terminal **MSYS2**, instale as dependências e compile (ajuste o caminho do `cd` para onde está sua pasta):

```bash
pacman -S --needed --noconfirm make pkg-config devkit-env switch-dev switch-pkg-config switch-sdl2 switch-sdl2_ttf switch-sdl2_mixer

export DEVKITPRO=/opt/devkitpro
export DEVKITA64=/opt/devkitpro/devkitA64
export PATH="/opt/devkitpro/tools/bin:/opt/devkitpro/devkitA64/bin:$PATH"

cd "/c/caminho/para/Tetr.-Master/switch-port"
make clean && make -j4
```

*(Ou simplesmente entre em `switch-port/` no MSYS2 e execute `bash build_msys2.sh`, que faz tudo acima automaticamente.)*

---

## Opção B — Compilação via Docker (`devkitpro/devkita64`)

Caso prefira usar **Docker** em vez do MSYS2, entre na pasta `switch-port/` e execute:

**Linux / macOS:**
```bash
docker run --rm -v "$(pwd):/project" -w /project devkitpro/devkita64 bash -c "dkp-pacman -Syu --noconfirm switch-sdl2 switch-sdl2_ttf switch-sdl2_mixer && make clean && make -j4"
```

**Windows (PowerShell com Docker Desktop):**
```powershell
docker run --rm -v "${PWD}:/project" -w /project devkitpro/devkita64 bash -c "dkp-pacman -Syu --noconfirm switch-sdl2 switch-sdl2_ttf switch-sdl2_mixer && make clean && make -j4"
```

Ao finalizar (seja pelo MSYS2 ou pelo Docker), o arquivo **`tetrio-nx.nro`** (100% offline, já com os SFX `.ogg` embutidos via RomFS) será gerado em `switch-port/`.

## Instalação no Nintendo Switch (Cartão SD)

1. Copie o binário para:
   ```text
   sdmc:/switch/tetrio-nx/tetrio-nx.nro
   ```
2. *(Opcional)* Adicione suas músicas offline (`.mp3`, `.ogg` ou `.wav`) em:
   ```text
   sdmc:/switch/tetrio-nx/music/
   ```
3. Configurações (`DAS`, `ARR`, `DCD`, `SDF`, regra de Spins, B2B Surge, HD Rumble, mapeamentos e recordes) ficam salvas automaticamente em:
   ```text
   sdmc:/switch/tetrio-nx/save.cfg
   ```
