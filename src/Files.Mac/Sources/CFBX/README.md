# FBX preview reader

Vendored ufbx from https://github.com/ufbx/ufbx at commit 1d097696e33b367bb3152b175aeb2d95193f9b6e. Licensed under MIT (selected from the upstream dual license); see Notices/LICENSE-ufbx. Vendored C/header line endings are normalized to CRLF; implementation is otherwise unchanged.

MacFilesFBX.c is the port adapter: triangulates polygon meshes, applies instance/world transforms and normal matrices, and copies diffuse vertex colors into bounded owned buffers. Animation, textures, and external FBX references are not loaded. Scene import allocations and output triangle count are capped.

The two blender_279_default FBX test fixtures come from the same upstream commit and license. They exercise ASCII and binary parsing.
