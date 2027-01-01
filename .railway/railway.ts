import { defineRailway, project, service, volume } from "railway/iac";

// User data lives on this volume: a plan that detaches or removes it must never be applied.
export default defineRailway(() => {
  const backendVolume = volume("backend-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "us-west2", sizeMB: 5000 });
  const backend = service("backend", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    healthcheck: "/health",
    healthcheckTimeout: 120,
    deploy: { restartPolicyType: "ON_FAILURE" },
    replicas: { "us-west2": 1 },
    volumeMounts: { "/data": backendVolume },
  });

  return project("captionit", {
    variables: { managed: false },
    resources: [backend, backendVolume],
  });
});
