# Personal Unraid test installation

This fork's template installs the personal all-in-one image from
`ghcr.io/lucagt78/wondermoney-aio:latest`. It is separate from the official installation:
the default name is `WonderMoney-Personale`, the host port is `3001`, and the data directory
is `/mnt/user/appdata/wondermoney-personale`. Check that the port and directory are unused;
never point the test installation at the existing instance's data.

## Publishing a version

The `Publish personal Unraid image` GitHub Actions workflow runs when a tag such as
`personal-v1.26.10-1` is pushed. It builds the API, web and all-in-one images for
**linux/amd64**, checks that the container starts and responds, and only then updates
`latest`. Both the app and server report `1.26.10-1` and the commit used for the build.
It does not build the Android app.

Enable Actions for the fork in GitHub if they are disabled. Once the first successful build
has created the `wondermoney-aio` package, set that package's visibility to **public** in its
GitHub package settings. New GHCR packages may initially be private. The API and web build
packages need not be public.

After testing and committing a version on the `personalizzazione` branch, push the branch,
then create and push a new tag on that commit:

```sh
git tag personal-v1.26.10-1
git push origin personal-v1.26.10-1
```

Use a new number for every release, for example `personal-v1.26.10-2`; never move or reuse
a tag. Wait for the workflow to succeed under **Actions** before installing or updating.
Do not rerun an older release after a newer one: a successful rerun would move `latest` back.
The startup check is not a substitute for testing the app or the Android client.

## Install on Unraid

After the branch and first successful image are available on GitHub and the package is
public, open the Unraid terminal and run:

```sh
wget -O /boot/config/plugins/dockerMan/templates-user/my-WonderMoney-Personale.xml \
  https://raw.githubusercontent.com/LucaGT78/wondermoney/personalizzazione/deploy/unraid/wondermoney.xml
```

In **Docker > Add Container**, select **WonderMoney-Personale** under **Template**. Check
that the host port and app data folder are separate from the existing instance. Set **App
URL** to the exact address used in the browser, including the selected port, and Apply.
The first account created is the instance administrator: complete setup on the local network
before exposing the instance to anyone else.

The new instance starts with an empty database. It does not import, replace or synchronize
the current installation's data. The [official Unraid guide](https://docs.wonder.money/en/docs/self-hosting/unraid)
explains optional settings and secure remote access.

## Updates and backups

After a new personal release passes its workflow, use **Check for Updates** and **Apply
Update** in Unraid's Docker tab. Back up the entire personal app data folder first, including
`postgres`, `storage` and `secrets.env`, with the container stopped for a consistent copy.
Database migrations run automatically on startup. A previous image does not necessarily
support a migrated database; restoring an earlier release may also require restoring its
matching backup. Keep the existing instance and its backup separate.
