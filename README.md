# Cerunite 账号站

账号中心与管理界面共用一个 Nuxt 静态站点。业务页面位于 [apps/account](apps/account/)，共享界面组件位于 [layers/ui](layers/ui/)。

从本仓库的 GitHub Release 复制生成器镜像地址，赋给 `FRONTEND_IMAGE`。在准备保存站点的目录运行以下命令，按提示填写后端 HTTPS 源地址。

```sh
docker run --rm -it -v "$PWD:/out" "$FRONTEND_IMAGE"
```

将生成的 `cerunite-site.zip` 解压到自己的静态主机，根目录中的 `index.html` 是站点入口。自动化部署可通过 `--api-base https://api.example.com` 或 `NUXT_PUBLIC_API_BASE` 环境变量传入地址。配套手册 `Cerunite-docs/deployment.md` 说明了静态路由的托管要求。

`docker run --rm "$FRONTEND_IMAGE" --version` 显示生成器版本。正式交付的生成器和它导出的站点在 `build-info.json` 中记录同一个发布标签。
