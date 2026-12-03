import { createServer } from "node:http";
import api from "./api-publica.js";

const port = Number(process.env.PORT || 4174);
createServer(api).listen(port, "127.0.0.1", () => console.log("API em http://127.0.0.1:" + port));
