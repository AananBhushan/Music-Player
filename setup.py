import os

# Base directory
base_dir = "resonance"

# Structure definition
structure = {
    "": ["package.json", ".env.example", ".gitignore", "server.js", "README.md"],
    "config": ["supabase.js"],
    "middleware": ["auth.js"],
    "routes": ["auth.js", "songs.js"],
    "public": ["index.html"],
    "public/css": ["style.css"],
    "public/js": ["api.js", "player.js", "app.js"],
    "uploads/songs": [".gitkeep"],
    "uploads/thumbnails": [".gitkeep"],
}

def create_structure(base, structure):
    for folder, files in structure.items():
        folder_path = os.path.join(base, folder)
        os.makedirs(folder_path, exist_ok=True)

        for file in files:
            file_path = os.path.join(folder_path, file)
            with open(file_path, "w") as f:
                pass  # create empty file

if __name__ == "__main__":
    create_structure(base_dir, structure)
    print("✅ Project structure created successfully!")