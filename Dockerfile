FROM --platform=$BUILDPLATFORM node:24-alpine AS sdk-build
WORKDIR /workspace/cerunite-sdk-ts
COPY --from=sdk /package.json /package-lock.json ./
RUN npm ci --ignore-scripts
COPY --from=sdk /src ./src
COPY --from=sdk /scripts ./scripts
COPY --from=sdk /tsconfig.json /tsconfig.cjs.json ./
RUN npm run build

FROM --platform=$BUILDPLATFORM node:24-alpine AS build
RUN npm install --global pnpm@11.25.0
COPY --from=sdk-build /workspace/cerunite-sdk-ts /workspace/cerunite-sdk-ts
WORKDIR /workspace/cerunite-experience
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/account/package.json ./apps/account/package.json
RUN pnpm install --frozen-lockfile
COPY . ./
RUN pnpm generate:template
ARG VERSION=dev
RUN node -e 'console.log(JSON.stringify({version: process.env.VERSION}))' > apps/account/.output/public/build-info.json

FROM python:3.14-alpine@sha256:612257d84643cd0004760235eac1b33ca0b4b7d45910a9644033020e9a316487 AS generator
WORKDIR /out
ENTRYPOINT ["python3", "/opt/cerunite/generate.py"]

FROM generator AS release
COPY generate.py ./LICENSE /opt/cerunite/
COPY template/ /opt/cerunite/template/

FROM generator AS production
COPY generator/generate.py ./LICENSE /opt/cerunite/
COPY --from=build /workspace/cerunite-experience/apps/account/.output/public/ /opt/cerunite/template/
COPY ./LICENSE /opt/cerunite/template/licences/cerunite.txt
# cspell:disable-next-line
COPY layers/ui/app/utils/calling-codes.LICENSE /opt/cerunite/template/licences/calling-codes.txt
