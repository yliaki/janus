payload/tools/hpatchz: HDiffPatch v5.1.3 (MIT, HDiffPatch-LICENSE), built
with hdiffpatch-case-insensitive.patch (old paths resolved case-insensitively:
the Steam conversion patch names voice_jp/wma, the install has VOICE_JP/WMA):

    git clone -b v5.1.3 https://github.com/sisong/HDiffPatch
    git clone https://github.com/sisong/lzma && git clone https://github.com/sisong/libmd5
    git clone https://github.com/sisong/xxHash
    cd HDiffPatch && git apply ../hdiffpatch-case-insensitive.patch
    make -j8 hpatchz ZSTD=0 BZIP2=0 ZLIB=0 BSD=0 VCD=0 LDEF=0 && strip hpatchz
