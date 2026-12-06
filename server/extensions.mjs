import { runtime } from "../framework/language.mjs";
import { externalServices, jsonTools } from "../framework/network.mjs";
import { mediaTools } from "../framework/media.mjs";
import { jobQueue } from "../framework/jobs.mjs";
import { database, files } from "../framework/storage.mjs";
export function extensionTools(env, store) {
  const services = typeof env.WA_SERVICES === "string" ? JSON.parse(env.WA_SERVICES) : env.WA_SERVICES || {};
  const net = externalServices(services, env.WA_FETCH || fetch);
  async function download(service, path, dest) {
    const response = await net.download(service, path);
    return store.write(dest, response.bytes, response.type || "application/octet-stream");
  }
  const shell = env.WA_SHELL ? env.WA_SHELL(services, store) : {
    run() {
      throw Error("Native processes require the Node adapter");
    },
    async curl(service, path) {
      const r = await net.api.request(service, path);
      if (!r.ok) throw Error("HTTP request failed");
      return r.text;
    },
    wget: download
  };
  return {
    api: {
      ...net.api,
      download
    },
    json: jsonTools,
    soap: net.soap,
    shell,
    ...mediaTools(store)
  };
}

// The registry is application code. A client cannot submit a command, URL or new handler.
export function applicationJobs(env, program, registry) {
  const store = files(env.BUCKET),
    db = database(env.DB, {
      products: "products"
    });
  const handlers = Object.create(null);
  for (const [name, target] of Object.entries(registry)) {
    handlers[name] = async (payload, context) => {
      const vm = runtime(program, {
        ...extensionTools(env, store),
        db,
        file: store,
        job: {
          enqueue: queue.enqueue,
          status: queue.get
        }
      });
      return vm.invoke(await vm.object(target.class, []), target.method, [payload, context]);
    };
  }
  const queue = jobQueue(env.DB, handlers);
  return queue;
}
