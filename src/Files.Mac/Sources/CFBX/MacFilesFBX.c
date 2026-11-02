#include "include/MacFilesFBX.h"
#include "ufbx.h"
#include <stdlib.h>
#include <stdio.h>
#include <math.h>
#include <string.h>

void mf_free_mesh(MFMesh *mesh) {
    free(mesh->positions); free(mesh->normals); free(mesh->colors);
    memset(mesh, 0, sizeof(*mesh));
}
int mf_load_fbx(const char *path, MFMesh *output, char *error, size_t error_size) {
    memset(output, 0, sizeof(*output));
    ufbx_load_opts opts = {0};
    opts.temp_allocator.memory_limit = 128 * 1024 * 1024;
    opts.result_allocator.memory_limit = 256 * 1024 * 1024;
    opts.generate_missing_normals = true;
    opts.ignore_animation = true; opts.ignore_embedded = true;
    opts.target_axes = ufbx_axes_right_handed_y_up; opts.target_unit_meters = 1.0;
    ufbx_error failure;
    ufbx_scene *scene = ufbx_load_file(path, &opts, &failure);
    if (!scene) { snprintf(error, error_size, "%.*s", (int)failure.description.length, failure.description.data); return 0; }
    size_t triangles = 0, max_indices = 0;
    for (size_t i = 0; i < scene->nodes.count; i++) {
        ufbx_mesh *mesh = scene->nodes.data[i]->mesh;
        if (!mesh) continue;
        if (mesh->num_triangles > 1000000 - triangles) { snprintf(error, error_size, "Mesh exceeds the one-million-triangle preview limit."); goto fail; }
        triangles += mesh->num_triangles;
        if (mesh->max_face_triangles * 3 > max_indices) max_indices = mesh->max_face_triangles * 3;
        output->mesh_count++;
    }
    if (!triangles) { snprintf(error, error_size, "No polygon mesh was found in this file."); goto fail; }
    output->positions = malloc(triangles * 9 * sizeof(float));
    output->normals = malloc(triangles * 9 * sizeof(float));
    output->colors = malloc(triangles * 12 * sizeof(float));
    uint32_t *indices = malloc(max_indices * sizeof(uint32_t));
    if (!output->positions || !output->normals || !output->colors || !indices) {
        free(indices); snprintf(error, error_size, "Not enough memory to preview this mesh."); goto fail;
    }
    for (size_t i = 0; i < scene->nodes.count; i++) {
        ufbx_node *node = scene->nodes.data[i]; ufbx_mesh *mesh = node->mesh;
        if (!mesh) continue;
        ufbx_matrix normal_matrix = ufbx_matrix_for_normals(&node->geometry_to_world);
        for (size_t f = 0; f < mesh->faces.count; f++) {
            ufbx_face face = mesh->faces.data[f];
            if (face.num_indices < 3) continue;
            uint32_t count = ufbx_triangulate_face(indices, max_indices, mesh, face);
            ufbx_vec3 color = {0.66, 0.72, 0.82};
            if (f < mesh->face_material.count && mesh->face_material.data[f] < node->materials.count) {
                ufbx_material *material = node->materials.data[mesh->face_material.data[f]];
                if (material->fbx.diffuse_color.has_value) color = material->fbx.diffuse_color.value_vec3;
            }
            for (size_t j = 0; j < (size_t)count * 3; j++) {
                ufbx_vec3 p = ufbx_transform_position(&node->geometry_to_world, ufbx_get_vertex_vec3(&mesh->vertex_position, indices[j]));
                ufbx_vec3 n = ufbx_transform_direction(&normal_matrix, ufbx_get_vertex_vec3(&mesh->vertex_normal, indices[j]));
                if (!isfinite(p.x) || !isfinite(p.y) || !isfinite(p.z) || fabs(p.x) > 1e20 || fabs(p.y) > 1e20 || fabs(p.z) > 1e20) {
                    free(indices); snprintf(error, error_size, "Mesh has invalid vertex coordinates."); goto fail;
                }
                double length = sqrt(n.x*n.x + n.y*n.y + n.z*n.z);
                if (!isfinite(length) || length < 1e-20) { n = (ufbx_vec3){0,1,0}; length = 1; }
                size_t v = output->vertex_count++;
                output->positions[v*3] = (float)p.x; output->positions[v*3+1] = (float)p.y; output->positions[v*3+2] = (float)p.z;
                output->normals[v*3] = (float)(n.x/length); output->normals[v*3+1] = (float)(n.y/length); output->normals[v*3+2] = (float)(n.z/length);
                output->colors[v*4] = (float)color.x; output->colors[v*4+1] = (float)color.y; output->colors[v*4+2] = (float)color.z; output->colors[v*4+3] = 1;
            }
        }
    }
    free(indices); ufbx_free_scene(scene); return 1;
fail:
    ufbx_free_scene(scene); mf_free_mesh(output); return 0;
}
