#ifndef MACFILES_FBX_H
#define MACFILES_FBX_H
#include <stddef.h>
#include <stdint.h>
typedef struct {
    float *positions;
    float *normals;
    float *colors;
    size_t vertex_count;
    size_t mesh_count;
} MFMesh;
int mf_load_fbx(const char *path, MFMesh *output, char *error, size_t error_size);
void mf_free_mesh(MFMesh *mesh);
#endif
