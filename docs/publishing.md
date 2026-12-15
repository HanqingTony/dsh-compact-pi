# Publishing dsh-compact-pi

Use Node.js `^24.22.3 || >=26.13.1`. Use `<DSH base>-b<DCP build>` for new releases. Record the exact bundled DSH version in the changelog. See the [release naming and support rules](support.md#release-names).

If upstream compaction is unchanged and compatibility checks pass, record the results in both support guides and stop here unless DCP has independent changes to ship. Keep the current package version and tags.

## Verify a release

```bash
npm ci
npm run check
npm run test:package
npm run test:resume -- 1.10.0
npm run test:dsh-backend
```

`test:package` creates the tarball and checks an isolated production installation, a rebuild from the included upstream source and loading through pi. Review the packed file list before publication; credentials and session data must not be included.

See [testing](testing.md) for the resume and migration matrix. If the source snapshot changed, compare it to the exact upstream checkout with `npm run vendor:verify -- /path/to/deepseek-harness`.

## npm

Authenticate interactively with `npm login`, then verify the intended publisher with `npm whoami`. Do not put authentication tokens in this repository.

```bash
version=$(node -p "require('./package.json').version")
npm publish "./dsh-compact-pi-${version}.tgz" --access public --tag latest
```

The package's `publishConfig` defaults to the public npm registry and the `beta` tag for candidate builds. Use the tested tarball and set `--tag latest` for the public release. Verify with `npm view dsh-compact-pi dist-tags`. Users can install with `pi install npm:dsh-compact-pi@latest` or pin the exact version.

```bash
pi install "npm:dsh-compact-pi@${version}"
```

Restart pi or run `/reload`, then `/dcp-status`. Remove a previous local DCP package entry before loading the published package to avoid registering the extension twice. Run `pi list` to identify the installed source and `pi remove <source>` to remove it.

The package is listed in the [Pi package catalog](https://pi.dev/packages/dsh-compact-pi). The `pi-package` keyword keeps future releases eligible for discovery. Check the registry tag and the gallery page after publishing.

## Git

GitHub also hosts tagged releases:

```bash
pi install "git:github.com/HanqingTony/dsh-compact-pi@v${version}"
```

A Git release must include `dist/`, `vendor/` and the package manifest so installing it does not require development dependencies or an upstream checkout. Tag only the verified release commit. Keep source provenance and third-party licenses in the repository and tarball.

Tags pin installations: publishing a new tag does not upgrade users pinned to an older one. Tell users to install the new tag explicitly, or omit the ref to follow `main`. `pi update` updates pi itself; package updates use `pi update --extensions` or `pi update <source>`. Document the reload and version check with each release. See [Update or switch installation sources](help.md#update-or-switch-installation-sources) for the user-facing commands.

Update the pinned tag example in the usage guide. After validation, commit the source and generated files, push the commit and annotated version tag, and create a GitHub prerelease with the matching section of `CHANGELOG.md` and the tarball produced by `test:package`. Install the public tag in a temporary pi agent directory and verify that the extension loads and exposes its commands.
