cmake_minimum_required(VERSION 3.25)
project(aegon_vacuum LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 26)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
add_compile_options(-O3 -march=native)

find_package(Aegon REQUIRED)
find_package(glaze REQUIRED)
find_package(Threads REQUIRED)

add_executable(aegon main.cpp)
target_link_libraries(aegon PRIVATE Aegon::http Aegon::net Aegon::core glaze::glaze Threads::Threads)
