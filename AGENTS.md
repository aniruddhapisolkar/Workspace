# Workspace releases

For every app change, update the source in this repository and test it on macOS. Rebuild the app and replace the root `Workspace.dmg`. Update `~/Downloads/Workspace.dmg` and `/Applications/Workspace.app` on the owner's Mac from the same build. Verify the disk image, signature, and installed copy. Preserve the user's data.

Commit the changes, including the rebuilt DMG, directly to `main` and push to GitHub. Verify that the remote branch has the intended commit.
