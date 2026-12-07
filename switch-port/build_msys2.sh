#!/usr/bin/env bash
# =============================================================================
# TETR.LAB NX v3.0 — Script de Compilação Nativa via MSYS2 (Windows, sem Docker)
# Gera tetrio-nx.nro (100% offline) usando devkitPro / devkitA64 no MSYS2.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "=== TETR.LAB NX v3.0 — Build MSYS2 (Nintendo Switch) ==="

# 1. Configura os repositórios oficiais do devkitPro caso seja um MSYS2 padrão (C:\msys64)
if ! grep -q "\[dkp-libs\]" /etc/pacman.conf 2>/dev/null; then
    echo "[1/4] Configurando chaves e repositórios do devkitPro no MSYS2..."
    pacman-key --init
    pacman-key --recv BC26F752D25B92CE272E0F44F7FD5492264BB9D0 --keyserver keyserver.ubuntu.com
    pacman-key --lsign BC26F752D25B92CE272E0F44F7FD5492264BB9D0
    pacman -U --noconfirm https://pkg.devkitpro.org/devkitpro-keyring.pkg.tar.zst || \
    pacman -U --noconfirm https://pkg.devkitpro.org/devkitpro-keyring.pkg.tar.xz

    cat << 'EOF' >> /etc/pacman.conf

[dkp-libs]
Server = https://pkg.devkitpro.org/packages

[dkp-windows]
Server = https://pkg.devkitpro.org/packages/windows/$arch/
EOF
    pacman -Sy
else
    echo "[1/4] Repositórios do devkitPro já configurados no MSYS2."
fi

# 2. Instala o toolchain Switch (devkitA64 + libnx + SDL2 + SDL2_ttf + SDL2_mixer)
echo "[2/4] Verificando/instalando pacotes Switch (devkitA64, libnx, SDL2)..."
pacman -S --needed --noconfirm \
    make \
    pkg-config \
    devkit-env \
    switch-dev \
    switch-pkg-config \
    switch-sdl2 \
    switch-sdl2_ttf \
    switch-sdl2_mixer

# 3. Exporta variáveis de ambiente do devkitPro para a sessão atual
export DEVKITPRO="/opt/devkitpro"
export DEVKITA64="/opt/devkitpro/devkitA64"
export PATH="/opt/devkitpro/tools/bin:/opt/devkitpro/devkitA64/bin:$PATH"

# 4. Compila o arquivo tetrio-nx.nro (com SFX .ogg embutidos no RomFS)
echo "[3/4] Compilando tetrio-nx.nro..."
JOBS="$(nproc 2>/dev/null || echo 4)"
make clean
make -j"$JOBS"

echo "[4/4] Concluído com sucesso! Arquivo gerado:"
ls -lh "$SCRIPT_DIR/tetrio-nx.nro"
