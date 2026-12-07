#---------------------------------------------------------------------------------
.SUFFIXES:
#---------------------------------------------------------------------------------

ifeq ($(strip $(DEVKITPRO)),)
$(error "Please set DEVKITPRO in your environment. export DEVKITPRO=/opt/devkitpro")
endif

TOPDIR ?= $(CURDIR)
include $(DEVKITPRO)/libnx/switch_rules

#---------------------------------------------------------------------------------
# TARGET is the name of the output (.nro / .elf)
#---------------------------------------------------------------------------------
TARGET		:=	tetrio-nx
BUILD		:=	build
SOURCES		:=	source
DATA		:=	data
INCLUDES	:=	source

APP_TITLE	:=	TETR.LAB NX
APP_AUTHOR	:=	TETR.LAB
APP_VERSION	:=	3.0.0

#---------------------------------------------------------------------------------
# Compiler & Linker Flags (C++17 + devkitA64 + SDL2 / SDL2_ttf / SDL2_mixer)
# 100% OFFLINE: Zero curl, zero sockets, zero network libraries!
#---------------------------------------------------------------------------------
ARCH	:=	-march=armv8-a+crc+crypto -mtune=cortex-a57 -mtp=soft -fPIE

CFLAGS	:=	-g -Wall -O2 -ffunction-sections \
			$(ARCH) $(DEFINES)

CFLAGS	+=	$(INCLUDE) -D__SWITCH__ \
			-I$(PORTLIBS)/include \
			-I$(PORTLIBS)/include/SDL2 \
			-I$(PORTLIBS)/include/freetype2

CXXFLAGS	:=	$(CFLAGS) -fno-rtti -fno-exceptions -std=gnu++17

ASFLAGS	:=	-g $(ARCH)
LDFLAGS	=	-specs=$(DEVKITPRO)/libnx/switch.specs -g $(ARCH) -Wl,-Map,$(notdir $*.map)

# Prefer pkg-config from devkitPro portlibs (resolves exact static link order for OGG/MP3/WAV)
HAS_SDL2_IMAGE := $(shell $(PORTLIBS)/bin/aarch64-none-elf-pkg-config --exists SDL2_image 2>/dev/null && echo yes)
ifeq ($(HAS_SDL2_IMAGE),yes)
	CFLAGS += -DHAVE_SDL2_IMAGE
	SDL_PKGS := SDL2_mixer SDL2_ttf SDL2_image sdl2
else
	HAS_LIBJPEG := $(shell $(PORTLIBS)/bin/aarch64-none-elf-pkg-config --exists libjpeg 2>/dev/null && echo yes)
	ifeq ($(HAS_LIBJPEG),yes)
		CFLAGS += -DHAVE_LIBJPEG
		SDL_PKGS := SDL2_mixer SDL2_ttf libjpeg sdl2
	else
		SDL_PKGS := SDL2_mixer SDL2_ttf sdl2
	endif
endif

SDL_LIBS := $(shell $(PORTLIBS)/bin/aarch64-none-elf-pkg-config --libs $(SDL_PKGS) 2>/dev/null)
ifeq ($(strip $(SDL_LIBS)),)
	SDL_LIBS := -lSDL2_mixer -lmpg123 -lvorbisidec -logg -lopusfile -lopus -lFLAC -lmodplug \
				-lSDL2_ttf -lfreetype -lpng -lz -lbz2 \
				-lSDL2 -lEGL -lGLESv2 -lglapi -ldrm_nouveau
endif

LIBS	:=	$(SDL_LIBS) -lstdc++ -lnx -lm

#---------------------------------------------------------------------------------
# Portlibs & libnx directories
#---------------------------------------------------------------------------------
LIBDIRS	:=	$(PORTLIBS) $(LIBNX)

#---------------------------------------------------------------------------------
# No edits needed below this line
#---------------------------------------------------------------------------------
ifneq ($(BUILD),$(notdir $(CURDIR)))

export OUTPUT	:=	$(CURDIR)/$(TARGET)
export TOPDIR	:=	$(CURDIR)

export VPATH	:=	$(foreach dir,$(SOURCES),$(CURDIR)/$(dir)) \
			$(foreach dir,$(DATA),$(CURDIR)/$(dir))

export DEPSDIR	:=	$(CURDIR)/$(BUILD)

CFILES		:=	$(foreach dir,$(SOURCES),$(notdir $(wildcard $(dir)/*.c)))
CPPFILES	:=	$(foreach dir,$(SOURCES),$(notdir $(wildcard $(dir)/*.cpp)))
SFILES		:=	$(foreach dir,$(SOURCES),$(notdir $(wildcard $(dir)/*.s)))
BINFILES	:=	$(foreach dir,$(DATA),$(notdir $(wildcard $(dir)/*.*)))

ifeq ($(strip $(CPPFILES)),)
	export LD	:=	$(CC)
else
	export LD	:=	$(CXX)
endif

export OFILES_BIN	:=	$(addsuffix .o,$(BINFILES))
export OFILES_SRC	:=	$(CPPFILES:.cpp=.o) $(CFILES:.c=.o) $(SFILES:.s=.o)
export OFILES 		:=	$(OFILES_BIN) $(OFILES_SRC)
export HFILES_BIN	:=	$(addsuffix .h,$(subst .,_,$(BINFILES)))

export INCLUDE	:=	$(foreach dir,$(INCLUDES),-I$(CURDIR)/$(dir)) \
			$(foreach dir,$(LIBDIRS),-I$(dir)/include) \
			-I$(CURDIR)/$(BUILD)

export LIBPATHS	:=	$(foreach dir,$(LIBDIRS),-L$(dir)/lib)

export BUILD_EXEFS_SRC := $(TOPDIR)/$(EXEFS_SRC)

ifeq ($(strip $(ICON)),)
	icons := $(wildcard *.jpg)
	ifneq (,$(findstring $(TARGET).jpg,$(icons)))
		export APP_ICON := $(TOPDIR)/$(TARGET).jpg
	else
		ifneq (,$(findstring icon.jpg,$(icons)))
			export APP_ICON := $(TOPDIR)/icon.jpg
		else
			export APP_ICON := $(DEVKITPRO)/libnx/default_icon.jpg
		endif
	endif
else
	export APP_ICON := $(TOPDIR)/$(ICON)
endif

ifeq ($(strip $(NO_ICON)),)
	export NROFLAGS += --icon="$(APP_ICON)"
endif

ifeq ($(strip $(NO_NACP)),)
	export NROFLAGS += --nacp="$(CURDIR)/$(TARGET).nacp"
endif

ifneq ($(APP_TITLEID),)
	export NACPFLAGS += --titleid=$(APP_TITLEID)
endif

ifeq ($(strip $(ROMFS)),)
	export ROMFS := $(BUILD)/romfs
endif

ifneq ($(ROMFS),)
	export NROFLAGS += --romfsdir="$(CURDIR)/$(ROMFS)"
endif

.PHONY: $(BUILD) clean all

all: $(BUILD)

$(BUILD):
	@[ -d $@ ] || mkdir -p $@
	@mkdir -p "$(CURDIR)/$(BUILD)/romfs"
	@if [ -d "$(CURDIR)/../public/sfx" ]; then cp -u "$(CURDIR)/../public/sfx/"*.ogg "$(CURDIR)/$(BUILD)/romfs/" 2>/dev/null || cp "$(CURDIR)/../public/sfx/"*.ogg "$(CURDIR)/$(BUILD)/romfs/" 2>/dev/null || true; fi
	@if [ -d "$(CURDIR)/romfs" ]; then cp -r "$(CURDIR)/romfs/." "$(CURDIR)/$(BUILD)/romfs/" 2>/dev/null || true; fi
	@$(MAKE) --no-print-directory -C $(BUILD) -f "$(CURDIR)/Makefile"

clean:
	@echo clean ...
	@rm -fr $(BUILD) $(TARGET).nro $(TARGET).nacp $(TARGET).elf

else

.PHONY: all

DEPENDS	:=	$(OFILES:.o=.d)

all	:	$(OUTPUT).nro

ifeq ($(strip $(NO_NACP)),)
$(OUTPUT).nro	:	$(OUTPUT).elf $(OUTPUT).nacp
else
$(OUTPUT).nro	:	$(OUTPUT).elf
endif

$(OUTPUT).elf	:	$(OFILES)

$(OFILES_SRC)	: $(HFILES_BIN)

-include $(DEPENDS)

endif
