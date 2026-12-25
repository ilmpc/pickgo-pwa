const { LOGIN: username, PASS: password } = process.env
if (!username || !password) throw Error("Нет LOGIN или PASS")
const headers = {"Content-Type":"application/json", Client:"pickgo-pwa", "App-Version":"0.1.0", DeviceId:crypto.randomUUID()}
async function rpc(method:string, params:object, token?:string) {
  const response = await fetch("https://picker.api.lenta.com/jrpc", {
    method:"POST", redirect:"error", signal:AbortSignal.timeout(12000),
    headers:token ? {...headers,SessionToken:token} : headers,
    body:JSON.stringify({jsonrpc:"2.0",method,id:crypto.randomUUID(),params})
  })
  const json = await response.json().catch(()=>null)
  console.log(method,response.status,response.headers.get("content-type"),"RPC error",Number(json?.error?.code),"result",!!json?.result)
  return json?.result
}
try {
  const auth = await rpc("authTokenGet",{username,password})
  if(auth?.token) {
    const list = await rpc("courierTasksList",{category:"COURIER_LIST_CATEGORY_DELIVERING"},auth.token)
    console.log("tasks",list?.tasks?.length)
  }
} catch {console.log("Ошибка соединения")}
