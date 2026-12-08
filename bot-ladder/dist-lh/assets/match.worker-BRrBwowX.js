var Wt=""+new URL("emscripten-module-uFzwHH0Y.wasm",import.meta.url).href,Ut={type:"sync",importFFI:()=>import("./ffi-C6dWcOWR.js").then(e=>e.QuickJSFFI),importModuleLoader:()=>import("./emscripten-module.browser-CKYZO8gP.js").then(e=>e.default)},Vt=Ut,U={JS_EVAL_TYPE_GLOBAL:0,JS_EVAL_TYPE_MODULE:1,JS_EVAL_FLAG_STRICT:8,JS_EVAL_FLAG_STRIP:16,JS_EVAL_FLAG_COMPILE_ONLY:32,JS_EVAL_FLAG_BACKTRACE_BARRIER:64},He={BaseObjects:1,Date:2,Eval:4,StringNormalize:8,RegExp:16,RegExpCompiler:32,JSON:64,Proxy:128,MapSet:256,TypedArrays:512,Promise:1024,BigInt:2048,BigFloat:4096,BigDecimal:8192,OperatorOverloading:16384,BignumExt:32768},pe={Pending:0,Fulfilled:1,Rejected:2},V={JS_GPN_STRING_MASK:1,JS_GPN_SYMBOL_MASK:2,JS_GPN_PRIVATE_MASK:4,JS_GPN_ENUM_ONLY:16,QTS_GPN_NUMBER_MASK:64,QTS_STANDARD_COMPLIANT_NUMBER:128},te={IsStrictlyEqual:0,IsSameValue:1,IsSameValueZero:2},Qt=Object.defineProperty,zt=(e,t)=>{for(var r in t)Qt(e,r,{get:t[r],enumerable:!0})};function K(...e){}var qt={};zt(qt,{QuickJSAsyncifyError:()=>ht,QuickJSAsyncifySuspended:()=>dt,QuickJSEmptyGetOwnPropertyNames:()=>gt,QuickJSEmscriptenModuleError:()=>xe,QuickJSHostRefInvalid:()=>L,QuickJSHostRefRangeExceeded:()=>yt,QuickJSMemoryLeakDetected:()=>Yt,QuickJSNotImplemented:()=>ft,QuickJSPromisePending:()=>mt,QuickJSUnknownIntrinsic:()=>pt,QuickJSUnwrapError:()=>we,QuickJSUseAfterFree:()=>ke,QuickJSWrongOwner:()=>ct});var we=class extends Error{constructor(e,t){let r=typeof e=="object"&&e&&"message"in e?String(e.message):String(e);super(r),this.cause=e,this.context=t,this.name="QuickJSUnwrapError"}},ct=class extends Error{constructor(){super(...arguments),this.name="QuickJSWrongOwner"}},ke=class extends Error{constructor(){super(...arguments),this.name="QuickJSUseAfterFree"}},ft=class extends Error{constructor(){super(...arguments),this.name="QuickJSNotImplemented"}},ht=class extends Error{constructor(){super(...arguments),this.name="QuickJSAsyncifyError"}},dt=class extends Error{constructor(){super(...arguments),this.name="QuickJSAsyncifySuspended"}},Yt=class extends Error{constructor(){super(...arguments),this.name="QuickJSMemoryLeakDetected"}},xe=class extends Error{constructor(){super(...arguments),this.name="QuickJSEmscriptenModuleError"}},pt=class extends TypeError{constructor(){super(...arguments),this.name="QuickJSUnknownIntrinsic"}},mt=class extends Error{constructor(){super(...arguments),this.name="QuickJSPromisePending"}},gt=class extends Error{constructor(){super(...arguments),this.name="QuickJSEmptyGetOwnPropertyNames"}},yt=class extends Error{constructor(){super(...arguments),this.name="QuickJSHostRefRangeExceeded"}},L=class extends Error{constructor(){super(...arguments),this.name="QuickJSHostRefInvalid"}};function*bt(e){return yield e}function Kt(e){return bt(je(e))}var Ie=bt;Ie.of=Kt;function Je(e,t){return(...r)=>{let n=t.call(e,Ie,...r);return je(n)}}function Xt(e,t){let r=t.call(e,Ie);return je(r)}function je(e){function t(r){return r.done?r.value:r.value instanceof Promise?r.value.then(n=>t(e.next(n)),n=>t(e.throw(n))):t(e.next(r.value))}return t(e.next())}var N=class{[Symbol.dispose](){return this.dispose()}},Se=Symbol.dispose??Symbol.for("Symbol.dispose"),$e=N.prototype;$e[Se]||($e[Se]=function(){return this.dispose()});var R=class vt extends N{constructor(t,r,n,i){super(),this._value=t,this.copier=r,this.disposer=n,this._owner=i,this._alive=!0,this._constructorStack=void 0}get alive(){return this._alive}get value(){return this.assertAlive(),this._value}get owner(){return this._owner}get dupable(){return!!this.copier}dup(){if(this.assertAlive(),!this.copier)throw new Error("Non-dupable lifetime");return new vt(this.copier(this._value),this.copier,this.disposer,this._owner)}consume(t){this.assertAlive();let r=t(this);return this.dispose(),r}map(t){return this.assertAlive(),t(this)}tap(t){return t(this),this}dispose(){this.assertAlive(),this.disposer&&this.disposer(this._value),this._alive=!1}assertAlive(){if(!this.alive)throw this._constructorStack?new ke(`Lifetime not alive
${this._constructorStack}
Lifetime used`):new ke("Lifetime not alive")}},H=class extends R{constructor(e,t){super(e,void 0,void 0,t)}get dupable(){return!0}dup(){return this}dispose(){}},Ge=class extends R{constructor(e,t,r,n){super(e,t,r,n)}dispose(){this._alive=!1}};function me(e,t){let r;try{e.dispose()}catch(n){r=n}if(t&&r)throw Object.assign(t,{message:`${t.message}
 Then, failed to dispose scope: ${r.message}`,disposeError:r}),t;if(t||r)throw t||r}var E=class oe extends N{constructor(){super(...arguments),this._disposables=new R(new Set),this.manage=t=>(this._disposables.value.add(t),t)}static withScope(t){let r=new oe,n;try{return t(r)}catch(i){throw n=i,i}finally{me(r,n)}}static withScopeMaybeAsync(t,r){return Xt(void 0,function*(n){let i=new oe,a;try{return yield*n.of(r.call(t,n,i))}catch(s){throw a=s,s}finally{me(i,a)}})}static async withScopeAsync(t){let r=new oe,n;try{return await t(r)}catch(i){throw n=i,i}finally{me(r,n)}}get alive(){return this._disposables.alive}dispose(){let t=Array.from(this._disposables.value.values()).reverse();for(let r of t)r.alive&&r.dispose();this._disposables.dispose()}};function Zt(e){let t=e?Array.from(e):[];function r(){return t.forEach(i=>i.alive?i.dispose():void 0)}function n(){return t.some(i=>i.alive)}return Object.defineProperty(t,Se,{configurable:!0,enumerable:!1,value:r}),Object.defineProperty(t,"dispose",{configurable:!0,enumerable:!1,value:r}),Object.defineProperty(t,"alive",{configurable:!0,enumerable:!1,get:n}),t}function fe(e){return!!(e&&(typeof e=="object"||typeof e=="function")&&"alive"in e&&typeof e.alive=="boolean"&&"dispose"in e&&typeof e.dispose=="function")}var Me=class wt extends N{static success(t){return new er(t)}static fail(t,r){return new tr(t,r)}static is(t){return t instanceof wt}},er=class extends Me{constructor(e){super(),this.value=e}get alive(){return fe(this.value)?this.value.alive:!0}dispose(){fe(this.value)&&this.value.dispose()}unwrap(){return this.value}unwrapOr(e){return this.value}},tr=class extends Me{constructor(e,t){super(),this.error=e,this.onUnwrap=t}get alive(){return fe(this.error)?this.error.alive:!0}dispose(){fe(this.error)&&this.error.dispose()}unwrap(){throw this.onUnwrap(this),this.error}unwrapOr(e){return e}},Q=Me,rr=class extends N{constructor(e){super(),this.resolve=t=>{this.resolveHandle.alive&&(this.context.unwrapResult(this.context.callFunction(this.resolveHandle,this.context.undefined,t||this.context.undefined)).dispose(),this.disposeResolvers(),this.onSettled())},this.reject=t=>{this.rejectHandle.alive&&(this.context.unwrapResult(this.context.callFunction(this.rejectHandle,this.context.undefined,t||this.context.undefined)).dispose(),this.disposeResolvers(),this.onSettled())},this.dispose=()=>{this.handle.alive&&this.handle.dispose(),this.disposeResolvers()},this.context=e.context,this.owner=e.context.runtime,this.handle=e.promiseHandle,this.settled=new Promise(t=>{this.onSettled=t}),this.resolveHandle=e.resolveHandle,this.rejectHandle=e.rejectHandle}get alive(){return this.handle.alive||this.resolveHandle.alive||this.rejectHandle.alive}disposeResolvers(){this.resolveHandle.alive&&this.resolveHandle.dispose(),this.rejectHandle.alive&&this.rejectHandle.dispose()}},kt=class{constructor(e){this.module=e}toPointerArray(e){let t=new Int32Array(e.map(i=>i.value)),r=t.length*t.BYTES_PER_ELEMENT,n=this.module._malloc(r);return new Uint8Array(this.module.HEAPU8.buffer,n,r).set(new Uint8Array(t.buffer)),new R(n,void 0,i=>this.module._free(i))}newTypedArray(e,t){let r=new e(new Array(t).fill(0)),n=r.length*r.BYTES_PER_ELEMENT,i=this.module._malloc(n),a=new e(this.module.HEAPU8.buffer,i,t);return a.set(r),new R({typedArray:a,ptr:i},void 0,s=>this.module._free(s.ptr))}newMutablePointerArray(e){return this.newTypedArray(Int32Array,e)}newHeapCharPointer(e){let t=this.module.lengthBytesUTF8(e),r=t+1,n=this.module._malloc(r);return this.module.stringToUTF8(e,n,r),new R({ptr:n,strlen:t},void 0,i=>this.module._free(i.ptr))}newHeapBufferPointer(e){let t=e.byteLength,r=this.module._malloc(t);return this.module.HEAPU8.set(e,r),new R({pointer:r,numBytes:t},void 0,n=>this.module._free(n.pointer))}consumeHeapCharPointer(e){let t=this.module.UTF8ToString(e);return this.module._free(e),t}};function nr(e){if(!e)return 0;let t=0;for(let[r,n]of Object.entries(e)){if(!(r in He))throw new pt(r);n&&(t|=He[r])}return t}function ir(e){if(typeof e=="number")return e;if(e===void 0)return 0;let{type:t,strict:r,strip:n,compileOnly:i,backtraceBarrier:a}=e,s=0;return t==="global"&&(s|=U.JS_EVAL_TYPE_GLOBAL),t==="module"&&(s|=U.JS_EVAL_TYPE_MODULE),r&&(s|=U.JS_EVAL_FLAG_STRICT),n&&(s|=U.JS_EVAL_FLAG_STRIP),i&&(s|=U.JS_EVAL_FLAG_COMPILE_ONLY),a&&(s|=U.JS_EVAL_FLAG_BACKTRACE_BARRIER),s}function ar(e){if(typeof e=="number")return e;if(e===void 0)return 0;let{strings:t,symbols:r,quickjsPrivate:n,onlyEnumerable:i,numbers:a,numbersAsStrings:s}=e,o=0;return t&&(o|=V.JS_GPN_STRING_MASK),r&&(o|=V.JS_GPN_SYMBOL_MASK),n&&(o|=V.JS_GPN_PRIVATE_MASK),i&&(o|=V.JS_GPN_ENUM_ONLY),a&&(o|=V.QTS_GPN_NUMBER_MASK),s&&(o|=V.QTS_STANDARD_COMPLIANT_NUMBER),o}function sr(...e){let t=[];for(let r of e)r!==void 0&&(t=t.concat(r));return t}var or=class extends N{constructor(e,t){super(),this.handle=e,this.context=t,this._isDone=!1,this.owner=t.runtime}[Symbol.iterator](){return this}next(e){if(!this.alive||this._isDone)return{done:!0,value:void 0};let t=this._next??(this._next=this.context.getProp(this.handle,"next"));return this.callIteratorMethod(t,e)}return(e){if(!this.alive)return{done:!0,value:void 0};let t=this.context.getProp(this.handle,"return");if(t===this.context.undefined&&e===void 0)return this.dispose(),{done:!0,value:void 0};let r=this.callIteratorMethod(t,e);return t.dispose(),this.dispose(),r}throw(e){if(!this.alive)return{done:!0,value:void 0};let t=e instanceof R?e:this.context.newError(e),r=this.context.getProp(this.handle,"throw"),n=this.callIteratorMethod(r,e);return t.alive&&t.dispose(),r.dispose(),this.dispose(),n}get alive(){return this.handle.alive}dispose(){this._isDone=!0,this.handle.dispose(),this._next?.dispose()}callIteratorMethod(e,t){let r=t?this.context.callFunction(e,this.handle,t):this.context.callFunction(e,this.handle);if(r.error)return this.dispose(),{value:r};let n=this.context.getProp(r.value,"done").consume(a=>this.context.dump(a)),i=this.context.getProp(r.value,"value");return r.value.dispose(),n&&this.dispose(),{value:Q.success(i),done:n}}},We=-2147483648,Ue=2147483647,le=0;function ge(e){return e>>8}var lr=class{constructor(){this.nextId=We,this.freelist=[],this.groups=new Map}put(e){let t=this.allocateId(),r=ge(t),n=this.groups.get(r);return n||(n=new Map,this.groups.set(r,n)),n.set(t,e),t}get(e){if(e===le)throw new L("no host reference id defined");let t=ge(e),r=this.groups.get(t);if(!r)throw new L(`host reference id ${e} is not defined`);let n=r.get(e);if(!n)throw new L(`host reference id ${e} is not defined`);return n}delete(e){if(e===le)throw new L("no host reference id defined");let t=ge(e),r=this.groups.get(t);if(!r)throw new L(`host reference id ${e} is not defined`);r.delete(e),r.size===0&&this.groups.delete(t),this.freelist.push(e)}allocateId(){if(this.freelist.length>0)return this.freelist.shift();if(this.nextId===le&&this.nextId++,this.nextId>Ue)throw new yt(`HostRefMap: too many host refs created without disposing. Max simultaneous host refs: ${Ue-We}`);return this.nextId++}},Ve=class extends N{constructor(e,t,r){if(r===le)throw new L("cannot create HostRef with undefined id");super(),this.runtime=e,this.handle=t,this.id=r}get alive(){return this.handle.alive}dispose(){this.handle.dispose()}get value(){return this.runtime.hostRefs.get(this.id)}},ur=class extends kt{constructor(e){super(e.module),this.scope=new E,this.copyJSValue=t=>this.ffi.QTS_DupValuePointer(this.ctx.value,t),this.freeJSValue=t=>{this.ffi.QTS_FreeValuePointer(this.ctx.value,t)},e.ownedLifetimes?.forEach(t=>this.scope.manage(t)),this.owner=e.owner,this.module=e.module,this.ffi=e.ffi,this.rt=e.rt,this.ctx=this.scope.manage(e.ctx)}get alive(){return this.scope.alive}dispose(){return this.scope.dispose()}[Symbol.dispose](){return this.dispose()}manage(e){return this.scope.manage(e)}consumeJSCharPointer(e){let t=this.module.UTF8ToString(e);return this.ffi.QTS_FreeCString(this.ctx.value,e),t}heapValueHandle(e,t){let r=t?n=>{t(),this.freeJSValue(n)}:this.freeJSValue;return new R(e,this.copyJSValue,r,this.owner)}staticHeapValueHandle(e){return this.manage(this.heapValueHandle(e)),new H(e,this.owner)}},cr=class extends N{constructor(e){super(),this._undefined=void 0,this._null=void 0,this._false=void 0,this._true=void 0,this._global=void 0,this._BigInt=void 0,this._Symbol=void 0,this._SymbolIterator=void 0,this._SymbolAsyncIterator=void 0,this.cToHostCallbacks={callFunction:(t,r,n,i,a)=>{if(t!==this.ctx.value)throw new Error("QuickJSContext instance received C -> JS call with mismatched ctx");let s=this.getFunction(a);return E.withScopeMaybeAsync(this,function*(o,l){let c=l.manage(new Ge(r,this.memory.copyJSValue,this.memory.freeJSValue,this.runtime)),f=new Array(n);for(let u=0;u<n;u++){let d=this.ffi.QTS_ArgvGetJSValueConstPointer(i,u);f[u]=l.manage(new Ge(d,this.memory.copyJSValue,this.memory.freeJSValue,this.runtime))}try{let u=yield*o(s.apply(c,f));if(u){if("error"in u&&u.error)throw this.runtime.debugLog("throw error",u.error),u.error;let d=l.manage(u instanceof R?u:u.value);return this.ffi.QTS_DupValuePointer(this.ctx.value,d.value)}return 0}catch(u){return this.errorToHandle(u).consume(d=>this.ffi.QTS_Throw(this.ctx.value,d.value))}})}},this.runtime=e.runtime,this.module=e.module,this.ffi=e.ffi,this.rt=e.rt,this.ctx=e.ctx,this.memory=new ur({...e,owner:this.runtime}),e.callbacks.setContextCallbacks(this.ctx.value,this.cToHostCallbacks),this.dump=this.dump.bind(this),this.getString=this.getString.bind(this),this.getNumber=this.getNumber.bind(this),this.resolvePromise=this.resolvePromise.bind(this),this.uint32Out=this.memory.manage(this.memory.newTypedArray(Uint32Array,1))}get alive(){return this.memory.alive}dispose(){this.memory.dispose()}get undefined(){if(this._undefined)return this._undefined;let e=this.ffi.QTS_GetUndefined();return this._undefined=new H(e)}get null(){if(this._null)return this._null;let e=this.ffi.QTS_GetNull();return this._null=new H(e)}get true(){if(this._true)return this._true;let e=this.ffi.QTS_GetTrue();return this._true=new H(e)}get false(){if(this._false)return this._false;let e=this.ffi.QTS_GetFalse();return this._false=new H(e)}get global(){if(this._global)return this._global;let e=this.ffi.QTS_GetGlobalObject(this.ctx.value);return this._global=this.memory.staticHeapValueHandle(e),this._global}newNumber(e){return this.memory.heapValueHandle(this.ffi.QTS_NewFloat64(this.ctx.value,e))}newString(e){let t=this.memory.newHeapCharPointer(e).consume(r=>this.ffi.QTS_NewString(this.ctx.value,r.value.ptr));return this.memory.heapValueHandle(t)}newUniqueSymbol(e){let t=(typeof e=="symbol"?e.description:e)??"",r=this.memory.newHeapCharPointer(t).consume(n=>this.ffi.QTS_NewSymbol(this.ctx.value,n.value.ptr,0));return this.memory.heapValueHandle(r)}newSymbolFor(e){let t=(typeof e=="symbol"?e.description:e)??"",r=this.memory.newHeapCharPointer(t).consume(n=>this.ffi.QTS_NewSymbol(this.ctx.value,n.value.ptr,1));return this.memory.heapValueHandle(r)}getWellKnownSymbol(e){return this._Symbol??(this._Symbol=this.memory.manage(this.getProp(this.global,"Symbol"))),this.getProp(this._Symbol,e)}newBigInt(e){if(!this._BigInt){let n=this.getProp(this.global,"BigInt");this.memory.manage(n),this._BigInt=new H(n.value,this.runtime)}let t=this._BigInt,r=String(e);return this.newString(r).consume(n=>this.unwrapResult(this.callFunction(t,this.undefined,n)))}newObject(e){e&&this.runtime.assertOwned(e);let t=e?this.ffi.QTS_NewObjectProto(this.ctx.value,e.value):this.ffi.QTS_NewObject(this.ctx.value);return this.memory.heapValueHandle(t)}newArray(){let e=this.ffi.QTS_NewArray(this.ctx.value);return this.memory.heapValueHandle(e)}newArrayBuffer(e){let t=new Uint8Array(e),r=this.memory.newHeapBufferPointer(t),n=this.ffi.QTS_NewArrayBuffer(this.ctx.value,r.value.pointer,t.length);return this.memory.heapValueHandle(n)}newPromise(e){let t=E.withScope(r=>{let n=r.manage(this.memory.newMutablePointerArray(2)),i=this.ffi.QTS_NewPromiseCapability(this.ctx.value,n.value.ptr),a=this.memory.heapValueHandle(i),[s,o]=Array.from(n.value.typedArray).map(l=>this.memory.heapValueHandle(l));return new rr({context:this,promiseHandle:a,resolveHandle:s,rejectHandle:o})});return e&&typeof e=="function"&&(e=new Promise(e)),e&&Promise.resolve(e).then(t.resolve,r=>r instanceof R?t.reject(r):this.newError(r).consume(t.reject)),t}newFunction(e,t){let r=typeof e=="function"?e:t;if(!r)throw new TypeError("Expected a function");return this.newFunctionWithOptions({name:typeof e=="string"?e:void 0,length:r.length,isConstructor:!1,fn:r})}newConstructorFunction(e,t){let r=typeof e=="function"?e:t;if(!r)throw new TypeError("Expected a function");return this.newFunctionWithOptions({name:typeof e=="string"?e:void 0,length:r.length,isConstructor:!0,fn:r})}newFunctionWithOptions(e){let{name:t,length:r,isConstructor:n,fn:i}=e,a=this.runtime.hostRefs.put(i);try{return this.memory.heapValueHandle(this.ffi.QTS_NewFunction(this.ctx.value,t??"",r,n,a))}catch(s){throw this.runtime.hostRefs.delete(a),s}}newError(e){let t=this.memory.heapValueHandle(this.ffi.QTS_NewError(this.ctx.value));return e&&typeof e=="object"?(e.name!==void 0&&this.newString(e.name).consume(r=>this.setProp(t,"name",r)),e.message!==void 0&&this.newString(e.message).consume(r=>this.setProp(t,"message",r))):typeof e=="string"?this.newString(e).consume(r=>this.setProp(t,"message",r)):e!==void 0&&this.newString(String(e)).consume(r=>this.setProp(t,"message",r)),t}newHostRef(e){let t=this.runtime.hostRefs.put(e);try{let r=this.memory.heapValueHandle(this.ffi.QTS_NewHostRef(this.ctx.value,t));return new Ve(this.runtime,r,t)}catch(r){throw this.runtime.hostRefs.delete(t),r}}toHostRef(e){let t=this.ffi.QTS_GetHostRefId(e.value);if(t!==0)return this.runtime.hostRefs.get(t),new Ve(this.runtime,e.dup(),t)}unwrapHostRef(e){let t=this.ffi.QTS_GetHostRefId(e.value);if(t===0)throw new L("handle is not a HostRef");return this.runtime.hostRefs.get(t)}typeof(e){return this.runtime.assertOwned(e),this.memory.consumeHeapCharPointer(this.ffi.QTS_Typeof(this.ctx.value,e.value))}getNumber(e){return this.runtime.assertOwned(e),this.ffi.QTS_GetFloat64(this.ctx.value,e.value)}getString(e){return this.runtime.assertOwned(e),this.memory.consumeJSCharPointer(this.ffi.QTS_GetString(this.ctx.value,e.value))}getSymbol(e){this.runtime.assertOwned(e);let t=this.memory.consumeJSCharPointer(this.ffi.QTS_GetSymbolDescriptionOrKey(this.ctx.value,e.value));return this.ffi.QTS_IsGlobalSymbol(this.ctx.value,e.value)?Symbol.for(t):Symbol(t)}getBigInt(e){this.runtime.assertOwned(e);let t=this.getString(e);return BigInt(t)}getArrayBuffer(e){this.runtime.assertOwned(e);let t=this.ffi.QTS_GetArrayBufferLength(this.ctx.value,e.value),r=this.ffi.QTS_GetArrayBuffer(this.ctx.value,e.value);if(!r)throw new Error("Couldn't allocate memory to get ArrayBuffer");return new R(this.module.HEAPU8.subarray(r,r+t),void 0,()=>this.module._free(r))}getPromiseState(e){this.runtime.assertOwned(e);let t=this.ffi.QTS_PromiseState(this.ctx.value,e.value);if(t<0)return{type:"fulfilled",value:e,notAPromise:!0};if(t===pe.Pending)return{type:"pending",get error(){return new mt("Cannot unwrap a pending promise")}};let r=this.ffi.QTS_PromiseResult(this.ctx.value,e.value),n=this.memory.heapValueHandle(r);if(t===pe.Fulfilled)return{type:"fulfilled",value:n};if(t===pe.Rejected)return{type:"rejected",error:n};throw n.dispose(),new Error(`Unknown JSPromiseStateEnum: ${t}`)}resolvePromise(e){this.runtime.assertOwned(e);let t=E.withScope(r=>{let n=r.manage(this.getProp(this.global,"Promise")),i=r.manage(this.getProp(n,"resolve"));return this.callFunction(i,n,e)});return t.error?Promise.resolve(t):new Promise(r=>{E.withScope(n=>{let i=n.manage(this.newFunction("resolve",l=>{r(this.success(l&&l.dup()))})),a=n.manage(this.newFunction("reject",l=>{r(this.fail(l&&l.dup()))})),s=n.manage(t.value),o=n.manage(this.getProp(s,"then"));this.callFunction(o,s,i,a).unwrap().dispose()})})}isEqual(e,t,r=te.IsStrictlyEqual){if(e===t)return!0;this.runtime.assertOwned(e),this.runtime.assertOwned(t);let n=this.ffi.QTS_IsEqual(this.ctx.value,e.value,t.value,r);if(n===-1)throw new ft("WASM variant does not expose equality");return!!n}eq(e,t){return this.isEqual(e,t,te.IsStrictlyEqual)}sameValue(e,t){return this.isEqual(e,t,te.IsSameValue)}sameValueZero(e,t){return this.isEqual(e,t,te.IsSameValueZero)}getProp(e,t){this.runtime.assertOwned(e);let r;return typeof t=="number"&&t>=0?r=this.ffi.QTS_GetPropNumber(this.ctx.value,e.value,t):r=this.borrowPropertyKey(t).consume(n=>this.ffi.QTS_GetProp(this.ctx.value,e.value,n.value)),this.memory.heapValueHandle(r)}getLength(e){if(this.runtime.assertOwned(e),!(this.ffi.QTS_GetLength(this.ctx.value,this.uint32Out.value.ptr,e.value)<0))return this.uint32Out.value.typedArray[0]}getOwnPropertyNames(e,t={strings:!0,numbersAsStrings:!0}){this.runtime.assertOwned(e),e.value;let r=ar(t);if(r===0)throw new gt("No options set, will return an empty array");return E.withScope(n=>{let i=n.manage(this.memory.newMutablePointerArray(1)),a=this.ffi.QTS_GetOwnPropertyNames(this.ctx.value,i.value.ptr,this.uint32Out.value.ptr,e.value,r);if(a)return this.fail(this.memory.heapValueHandle(a));let s=this.uint32Out.value.typedArray[0],o=i.value.typedArray[0],l=new Uint32Array(this.module.HEAP8.buffer,o,s),c=Array.from(l).map(f=>this.memory.heapValueHandle(f));return this.ffi.QTS_FreeVoidPointer(this.ctx.value,o),this.success(Zt(c))})}getIterator(e){let t=this._SymbolIterator??(this._SymbolIterator=this.memory.manage(this.getWellKnownSymbol("iterator")));return E.withScope(r=>{let n=r.manage(this.getProp(e,t)),i=this.callFunction(n,e);return i.error?i:this.success(new or(i.value,this))})}setProp(e,t,r){this.runtime.assertOwned(e),this.borrowPropertyKey(t).consume(n=>this.ffi.QTS_SetProp(this.ctx.value,e.value,n.value,r.value))}defineProp(e,t,r){this.runtime.assertOwned(e),E.withScope(n=>{let i=n.manage(this.borrowPropertyKey(t)),a=r.value||this.undefined,s=!!r.configurable,o=!!r.enumerable,l=!!r.value,c=r.get?n.manage(this.newFunction(r.get.name,r.get)):this.undefined,f=r.set?n.manage(this.newFunction(r.set.name,r.set)):this.undefined;this.ffi.QTS_DefineProp(this.ctx.value,e.value,i.value,a.value,c.value,f.value,s,o,l)})}callFunction(e,t,...r){this.runtime.assertOwned(e);let n,i=r[0];i===void 0||Array.isArray(i)?n=i??[]:n=r;let a=this.memory.toPointerArray(n).consume(o=>this.ffi.QTS_Call(this.ctx.value,e.value,t.value,n.length,o.value)),s=this.ffi.QTS_ResolveException(this.ctx.value,a);return s?(this.ffi.QTS_FreeValuePointer(this.ctx.value,a),this.fail(this.memory.heapValueHandle(s))):this.success(this.memory.heapValueHandle(a))}callMethod(e,t,r=[]){return this.getProp(e,t).consume(n=>this.callFunction(n,e,r))}evalCode(e,t="eval.js",r){let n=r===void 0?1:0,i=ir(r),a=this.memory.newHeapCharPointer(e).consume(o=>this.ffi.QTS_Eval(this.ctx.value,o.value.ptr,o.value.strlen,t,n,i)),s=this.ffi.QTS_ResolveException(this.ctx.value,a);return s?(this.ffi.QTS_FreeValuePointer(this.ctx.value,a),this.fail(this.memory.heapValueHandle(s))):this.success(this.memory.heapValueHandle(a))}throw(e){return this.errorToHandle(e).consume(t=>this.ffi.QTS_Throw(this.ctx.value,t.value))}borrowPropertyKey(e){return typeof e=="number"?this.newNumber(e):typeof e=="string"?this.newString(e):new H(e.value,this.runtime)}getMemory(e){if(e===this.rt.value)return this.memory;throw new Error("Private API. Cannot get memory from a different runtime")}dump(e){this.runtime.assertOwned(e);let t=this.typeof(e);if(t==="string")return this.getString(e);if(t==="number")return this.getNumber(e);if(t==="bigint")return this.getBigInt(e);if(t==="undefined")return;if(t==="symbol")return this.getSymbol(e);let r=this.getPromiseState(e);if(r.type==="fulfilled"&&!r.notAPromise)return e.dispose(),{type:r.type,value:r.value.consume(this.dump)};if(r.type==="pending")return e.dispose(),{type:r.type};if(r.type==="rejected")return e.dispose(),{type:r.type,error:r.error.consume(this.dump)};let n=this.memory.consumeJSCharPointer(this.ffi.QTS_Dump(this.ctx.value,e.value));try{return JSON.parse(n)}catch{return n}}unwrapResult(e){if(e.error){let t="context"in e.error?e.error.context:this,r=e.error.consume(n=>this.dump(n));if(r&&typeof r=="object"&&typeof r.message=="string"){let{message:n,name:i,stack:a,...s}=r,o=new we(r,t);typeof i=="string"&&(o.name=r.name),o.message=n;let l=o.stack;throw typeof a=="string"&&(o.stack=`${i}: ${n}
${r.stack}Host: ${l}`),Object.assign(o,s),o}throw new we(r)}return e.value}[Symbol.for("nodejs.util.inspect.custom")](){return this.alive?`${this.constructor.name} { ctx: ${this.ctx.value} rt: ${this.rt.value} }`:`${this.constructor.name} { disposed }`}getFunction(e){let t=this.runtime.hostRefs.get(e);if(typeof t!="function")throw new Error(`Host reference ${e} is not a function`);return t}errorToHandle(e){return e instanceof R?e:this.newError(e)}encodeBinaryJSON(e){let t=this.ffi.QTS_bjson_encode(this.ctx.value,e.value);return this.memory.heapValueHandle(t)}decodeBinaryJSON(e){let t=this.ffi.QTS_bjson_decode(this.ctx.value,e.value);return this.memory.heapValueHandle(t)}success(e){return Q.success(e)}fail(e){return Q.fail(e,t=>this.unwrapResult(t))}},fr=class extends N{constructor(e){super(),this.scope=new E,this.contextMap=new Map,this.hostRefs=new lr,this._debugMode=!1,this.cToHostCallbacks={freeHostRef:(t,r)=>{if(t!==this.rt.value)throw new Error("Runtime pointer mismatch");this.hostRefs.delete(r)},shouldInterrupt:t=>{if(t!==this.rt.value)throw new Error("QuickJSContext instance received C -> JS interrupt with mismatched rt");let r=this.interruptHandler;if(!r)throw new Error("QuickJSContext had no interrupt handler");return r(this)?1:0},loadModuleSource:Je(this,function*(t,r,n,i){let a=this.moduleLoader;if(!a)throw new Error("Runtime has no module loader");if(r!==this.rt.value)throw new Error("Runtime pointer mismatch");let s=this.contextMap.get(n)??this.newContext({contextPointer:n});try{let o=yield*t(a(i,s));if(typeof o=="object"&&"error"in o&&o.error)throw this.debugLog("cToHostLoadModule: loader returned error",o.error),o.error;let l=typeof o=="string"?o:"value"in o?o.value:o;return this.memory.newHeapCharPointer(l).value.ptr}catch(o){return this.debugLog("cToHostLoadModule: caught error",o),s.throw(o),0}}),normalizeModule:Je(this,function*(t,r,n,i,a){let s=this.moduleNormalizer;if(!s)throw new Error("Runtime has no module normalizer");if(r!==this.rt.value)throw new Error("Runtime pointer mismatch");let o=this.contextMap.get(n)??this.newContext({contextPointer:n});try{let l=yield*t(s(i,a,o));if(typeof l=="object"&&"error"in l&&l.error)throw this.debugLog("cToHostNormalizeModule: normalizer returned error",l.error),l.error;let c=typeof l=="string"?l:l.value;return o.getMemory(this.rt.value).newHeapCharPointer(c).value.ptr}catch(l){return this.debugLog("normalizeModule: caught error",l),o.throw(l),0}})},e.ownedLifetimes?.forEach(t=>this.scope.manage(t)),this.module=e.module,this.memory=new kt(this.module),this.ffi=e.ffi,this.rt=e.rt,this.callbacks=e.callbacks,this.scope.manage(this.rt),this.callbacks.setRuntimeCallbacks(this.rt.value,this.cToHostCallbacks),this.executePendingJobs=this.executePendingJobs.bind(this)}get alive(){return this.scope.alive}dispose(){return this.scope.dispose()}newContext(e={}){let t=nr(e.intrinsics),r=new R(e.contextPointer||this.ffi.QTS_NewContext(this.rt.value,t),void 0,i=>{this.contextMap.delete(i),this.callbacks.deleteContext(i),this.ffi.QTS_FreeContext(i)}),n=new cr({module:this.module,ctx:r,ffi:this.ffi,rt:this.rt,ownedLifetimes:e.ownedLifetimes,runtime:this,callbacks:this.callbacks});return this.contextMap.set(r.value,n),n}setModuleLoader(e,t){this.moduleLoader=e,this.moduleNormalizer=t,this.ffi.QTS_RuntimeEnableModuleLoader(this.rt.value,this.moduleNormalizer?1:0)}removeModuleLoader(){this.moduleLoader=void 0,this.ffi.QTS_RuntimeDisableModuleLoader(this.rt.value)}hasPendingJob(){return!!this.ffi.QTS_IsJobPending(this.rt.value)}setInterruptHandler(e){let t=this.interruptHandler;this.interruptHandler=e,t||this.ffi.QTS_RuntimeEnableInterruptHandler(this.rt.value)}removeInterruptHandler(){this.interruptHandler&&(this.ffi.QTS_RuntimeDisableInterruptHandler(this.rt.value),this.interruptHandler=void 0)}executePendingJobs(e=-1){let t=this.memory.newMutablePointerArray(1),r=this.ffi.QTS_ExecutePendingJob(this.rt.value,e??-1,t.value.ptr),n=t.value.typedArray[0];if(t.dispose(),n===0)return this.ffi.QTS_FreeValuePointerRuntime(this.rt.value,r),Q.success(0);let i=this.contextMap.get(n)??this.newContext({contextPointer:n}),a=i.getMemory(this.rt.value).heapValueHandle(r);if(i.typeof(a)==="number"){let s=i.getNumber(a);return a.dispose(),Q.success(s)}else{let s=Object.assign(a,{context:i});return Q.fail(s,o=>i.unwrapResult(o))}}setMemoryLimit(e){if(e<0&&e!==-1)throw new Error("Cannot set memory limit to negative number. To unset, pass -1");this.ffi.QTS_RuntimeSetMemoryLimit(this.rt.value,e)}computeMemoryUsage(){let e=this.getSystemContext().getMemory(this.rt.value);return e.heapValueHandle(this.ffi.QTS_RuntimeComputeMemoryUsage(this.rt.value,e.ctx.value))}dumpMemoryUsage(){return this.memory.consumeHeapCharPointer(this.ffi.QTS_RuntimeDumpMemoryUsage(this.rt.value))}setMaxStackSize(e){if(e<0)throw new Error("Cannot set memory limit to negative number. To unset, pass 0.");this.ffi.QTS_RuntimeSetMaxStackSize(this.rt.value,e)}assertOwned(e){if(e.owner&&e.owner.rt!==this.rt)throw new ct(`Handle is not owned by this runtime: ${e.owner.rt.value} != ${this.rt.value}`)}setDebugMode(e){this._debugMode=e,this.ffi.DEBUG&&this.rt.alive&&this.ffi.QTS_SetDebugLogEnabled(this.rt.value,e?1:0)}isDebugMode(){return this._debugMode}debugLog(...e){this._debugMode&&console.log("quickjs-emscripten:",...e)}[Symbol.for("nodejs.util.inspect.custom")](){return this.alive?`${this.constructor.name} { rt: ${this.rt.value} }`:`${this.constructor.name} { disposed }`}getSystemContext(){return this.context||(this.context=this.scope.manage(this.newContext())),this.context}},hr=class{constructor(e){this.freeHostRef=e.freeHostRef,this.callFunction=e.callFunction,this.shouldInterrupt=e.shouldInterrupt,this.loadModuleSource=e.loadModuleSource,this.normalizeModule=e.normalizeModule}},xt=class{constructor(e){this.contextCallbacks=new Map,this.runtimeCallbacks=new Map,this.suspendedCount=0,this.cToHostCallbacks=new hr({freeHostRef:(t,r,n)=>{let i=this.runtimeCallbacks.get(r);if(!i)throw new Error(`QuickJSRuntime(rt = ${r}) not found when trying to free HostRef(id = ${n})`);i.freeHostRef(r,n)},callFunction:(t,r,n,i,a,s)=>this.handleAsyncify(t,()=>{try{let o=this.contextCallbacks.get(r);if(!o)throw new Error(`QuickJSContext(ctx = ${r}) not found for C function call "${s}"`);return o.callFunction(r,n,i,a,s)}catch(o){return console.error("[C to host error: returning null]",o),0}}),shouldInterrupt:(t,r)=>this.handleAsyncify(t,()=>{try{let n=this.runtimeCallbacks.get(r);if(!n)throw new Error(`QuickJSRuntime(rt = ${r}) not found for C interrupt`);return n.shouldInterrupt(r)}catch(n){return console.error("[C to host interrupt: returning error]",n),1}}),loadModuleSource:(t,r,n,i)=>this.handleAsyncify(t,()=>{try{let a=this.runtimeCallbacks.get(r);if(!a)throw new Error(`QuickJSRuntime(rt = ${r}) not found for C module loader`);let s=a.loadModuleSource;if(!s)throw new Error(`QuickJSRuntime(rt = ${r}) does not support module loading`);return s(r,n,i)}catch(a){return console.error("[C to host module loader error: returning null]",a),0}}),normalizeModule:(t,r,n,i,a)=>this.handleAsyncify(t,()=>{try{let s=this.runtimeCallbacks.get(r);if(!s)throw new Error(`QuickJSRuntime(rt = ${r}) not found for C module loader`);let o=s.normalizeModule;if(!o)throw new Error(`QuickJSRuntime(rt = ${r}) does not support module loading`);return o(r,n,i,a)}catch(s){return console.error("[C to host module loader error: returning null]",s),0}})}),this.module=e,this.module.callbacks=this.cToHostCallbacks}setRuntimeCallbacks(e,t){this.runtimeCallbacks.set(e,t)}deleteRuntime(e){this.runtimeCallbacks.delete(e)}setContextCallbacks(e,t){this.contextCallbacks.set(e,t)}deleteContext(e){this.contextCallbacks.delete(e)}handleAsyncify(e,t){if(e)return e.handleSleep(n=>{try{let i=t();if(!(i instanceof Promise)){K("asyncify.handleSleep: not suspending:",i),n(i);return}if(this.suspended)throw new ht(`Already suspended at: ${this.suspended.stack}
Attempted to suspend at:`);this.suspended=new dt(`(${this.suspendedCount++})`),K("asyncify.handleSleep: suspending:",this.suspended),i.then(a=>{this.suspended=void 0,K("asyncify.handleSleep: resolved:",a),n(a)},a=>{K("asyncify.handleSleep: rejected:",a),console.error("QuickJS: cannot handle error in suspended function",a),this.suspended=void 0})}catch(i){throw this.suspended=void 0,i}});let r=t();if(r instanceof Promise)throw new Error("Promise return value not supported in non-asyncify context.");return r}};function St(e,t){t.interruptHandler&&e.setInterruptHandler(t.interruptHandler),t.maxStackSizeBytes!==void 0&&e.setMaxStackSize(t.maxStackSizeBytes),t.memoryLimitBytes!==void 0&&e.setMemoryLimit(t.memoryLimitBytes)}function Ot(e,t){t.moduleLoader&&e.setModuleLoader(t.moduleLoader),t.shouldInterrupt&&e.setInterruptHandler(t.shouldInterrupt),t.memoryLimitBytes!==void 0&&e.setMemoryLimit(t.memoryLimitBytes),t.maxStackSizeBytes!==void 0&&e.setMaxStackSize(t.maxStackSizeBytes)}var dr=class{constructor(e,t){this.module=e,this.ffi=t,this.callbacks=new xt(e)}newRuntime(e={}){let t=new R(this.ffi.QTS_NewRuntime(),void 0,n=>{this.ffi.QTS_FreeRuntime(n),this.callbacks.deleteRuntime(n)}),r=new fr({module:this.module,callbacks:this.callbacks,ffi:this.ffi,rt:t});return St(r,e),e.moduleLoader&&r.setModuleLoader(e.moduleLoader),r}newContext(e={}){let t=this.newRuntime(),r=t.newContext({...e,ownedLifetimes:sr(t,e.ownedLifetimes)});return t.context=r,r}evalCode(e,t={}){return E.withScope(r=>{let n=r.manage(this.newContext());Ot(n.runtime,t);let i=n.evalCode(e,"eval.js");if(t.memoryLimitBytes!==void 0&&n.runtime.setMemoryLimit(-1),i.error)throw n.dump(r.manage(i.error));return n.dump(r.manage(i.value))})}getWasmMemory(){let e=this.module.quickjsEmscriptenInit?.(()=>{})?.getWasmMemory?.();if(!e)throw new Error("Variant does not support getting WebAssembly.Memory");return e}getFFI(){return this.ffi}};async function pr(e){let t=ue(await e),[r,n,{QuickJSWASMModule:i}]=await Promise.all([t.importModuleLoader().then(ue),t.importFFI(),Promise.resolve().then(function(){return wi}).then(ue)]),a=await r();a.type="sync";let s=new n(a);return new i(a,s)}function ue(e){return e&&"default"in e&&e.default?e.default&&"default"in e.default&&e.default.default?e.default.default:e.default:e}function mr(e,t){return{...e,async importModuleLoader(){let r=ue(await e.importModuleLoader());return async function(){let n=t.emscriptenModule?{...t.emscriptenModule}:{},i=t.log??((...u)=>K("newVariant moduleLoader:",...u)),a=(u,d)=>(i(...u,d),d),s=u=>typeof u=="function"?u():u;(t.wasmLocation||t.wasmSourceMapLocation||t.locateFile)&&(n.locateFile=(u,d)=>{let w={fileName:u,relativeTo:d};if(u.endsWith(".wasm")&&t.wasmLocation!==void 0)return a(["locateFile .wasm: provide wasmLocation",w],t.wasmLocation);if(u.endsWith(".map")){if(t.wasmSourceMapLocation!==void 0)return a(["locateFile .map: provide wasmSourceMapLocation",w],t.wasmSourceMapLocation);if(t.wasmLocation&&!t.locateFile)return a(["locateFile .map: infer from wasmLocation",w],t.wasmLocation+".map")}return t.locateFile?a(["locateFile: use provided fn",w],t.locateFile(u,d)):a(["locateFile: unhandled, passthrough",w],u)}),t.wasmBinary&&(n.wasmBinary=await s(t.wasmBinary)),t.wasmMemory&&(n.wasmMemory=await s(t.wasmMemory));let o=t.wasmModule,l;o&&(n.instantiateWasm=async(u,d)=>{l??(l=Promise.resolve(s(o)));let w=await l;if(!w)throw new xe(`options.wasmModule returned ${String(w)}`);let S=await WebAssembly.instantiate(w,u);return d(S),S.exports}),n.monitorRunDependencies=u=>{i("monitorRunDependencies:",u)},n.quickjsEmscriptenInit=()=>gr(i);let c=r(n),f=n.quickjsEmscriptenInit?.(i);if(o&&f?.receiveWasmOffsetConverter&&!f.existingWasmOffsetConverter){let u=await s(t.wasmBinary)??new ArrayBuffer(0);l??(l=Promise.resolve(s(o)));let d=await l;if(!d)throw new xe(`options.wasmModule returned ${String(d)}`);f.receiveWasmOffsetConverter(u,d)}if(f?.receiveSourceMapJSON){let u=await s(t.wasmSourceMapData);typeof u=="string"?f.receiveSourceMapJSON(JSON.parse(u)):u?f.receiveSourceMapJSON(u):f.receiveSourceMapJSON({version:3,names:[],sources:[],mappings:""})}return c}}}}function gr(e){let t="mock called, emscripten module may not be initialized yet";return{mock:!0,removeRunDependency(r){e(`${t}: removeRunDependency called:`,r)},receiveSourceMapJSON(r){e(`${t}: receiveSourceMapJSON called:`,r)},WasmOffsetConverter:void 0,receiveWasmOffsetConverter(r,n){e(`${t}: receiveWasmOffsetConverter called:`,r,n)}}}const yr=1,br=3e3,vr=1,wr=20,kr=16777216,xr=16777216,Sr=131072,Or=100,Ar=40,Rr=100,Pr=4,Tr=300,Er=200,Cr=200,Ir={worker:{hp:20,vision:5,moveTicks:2,cost:50,buildTicks:40,trainedAt:"base",carry:10,mineTicks:20},marine:{hp:40,vision:6,moveTicks:2,cost:75,buildTicks:60,trainedAt:"barracks",range:4,damage:6,cooldown:10},brute:{hp:120,vision:5,moveTicks:3,cost:125,buildTicks:90,trainedAt:"barracks",range:1,damage:12,cooldown:8}},jr={base:{hp:500,vision:8,cost:null,buildTicks:null,trains:["worker"]},barracks:{hp:250,vision:6,cost:150,buildTicks:120,builtBy:"worker",trains:["marine","brute"]}},Mr={unitsShareCell:"No. Two units may not share a cell. When the next cell on a unit's shortest path holds a friendly unit that is idle, or that is heading into this unit's cell, the two change places; otherwise the unit steps to a free cell no farther from its goal, or waits that tick.",walls:"Walls block movement and do not block vision; vision is a radius.",distance:'Vision, weapon range and "next to" use Chebyshev distance (the larger of the x and y differences); movement is one cell up, right, down or left.',pathfinding:"A unit moves along a shortest path found by breadth-first search over the 4-neighbour grid, ties broken by the order up, right, down, left.",targeting:"Combat units attack the nearest enemy in range unless told to move or attack something else; every tie is broken by the lower entity id.",valueAtCap:"At the tick cap the player with the larger value wins and equal values are a draw. A player's value is the ore cost of their living units and finished barracks plus the ore in their bank; the base and the ore workers carry are not counted.",baseCost:"The base has no cost and no build time.",commandsPerTick:"A unit or building takes at most one command a tick: the last one wins and the others are logged as superseded. A command that leaves the current order unchanged is dropped.",tickOrder:"Each bot's onTick runs on the view of the tick's start (bot A first on even ticks, B first on odd ticks); its commands are checked and queued; then movement, combat, mining, production and deaths happen in that order.",matchEnd:"The match ends at once when a base is destroyed and the other player wins; when both bases fall in the same tick it is a draw.",buildings:"Every building fills one cell. A barracks is placed by a worker next to the cell, costs its ore when it is placed, and is finished after its build ticks of work by a worker next to it.",training:"A finished building trains one unit at a time; the cost is paid when training starts and the unit appears in the first free cell next to the building.",mining:"A worker next to an ore node mines 10 ore in 20 ticks, carries it to a cell next to its own base and goes back, until the node is empty.",fuel:"Each call to onTick gets between one and two units of the interpreter's interrupt counter (fuelPerTick is one unit; the count carries over from the last call), so leave room: a bot that does more than one unit of work on every tick goes over on some of them. A call that goes over is stopped and its commands discarded; a bot over budget on overBudgetForfeitTicks ticks forfeits. Array methods such as map, filter and indexOf spend fuel for every element they visit, as a loop written by hand does. Loading the source and onStart together may use fuelAtLoad units.",memory:"A bot's interpreter may hold memoryLimitBytes; a bot that passes it forfeits. Each bot runs in its own WebAssembly memory of sandboxMemoryMaxBytes, which never grows, so the limit holds for every allocation, also those the interpreter itself does not count.",randomness:"api.random(n) is the only randomness: an integer below n from a source seeded by the match seed and the bot's side. Date is frozen to the epoch and Math.random is absent.",bigint:"BigInt numbers (like 10n) are not available to bots: a single BigInt operation can run for seconds without using fuel. A source that holds one is refused at load, with its line.",codeFromString:'Making code from a string is not available to bots: eval, Function and the constructor of generators throw "Making code from a string is not available to bots".',async:"Promise, async functions, await and import() are not available to bots: Promise is undefined, an async function onTick is refused at load, and calling an async function, or import(), throws a TypeError that says so, and an async function is never freed, so a bot that makes one on every tick runs out of memory. Write onTick as a plain function; a match never waits for anything.",hiddenOrders:"A build or mine order is checked against what the bot knows, not against what it cannot see: an order to build where a hidden enemy building stands, or to mine a remembered node that was emptied out of sight, is accepted, and it ends when the worker arrives or sees that the cell is taken or the node is gone."};var At={version:yr,tickCap:br,fuelPerTick:vr,fuelAtLoad:wr,memoryLimitBytes:kr,sandboxMemoryMaxBytes:xr,maxStackBytes:Sr,overBudgetForfeitTicks:Or,maxUnitsPerPlayer:Ar,startOre:Rr,startWorkers:Pr,nodeOre:Tr,logLinesPerMatch:Er,logLineChars:Cr,units:Ir,buildings:jr,answers:Mr};const h=At,Oe=["marine","brute"];function x(e){return e==="worker"||e==="marine"||e==="brute"}function Rt(e){if(x(e)){const r=h.units[e];return{hp:r.hp,vision:r.vision,cost:r.cost}}const t=h.buildings[e];return{hp:t.hp,vision:t.vision,cost:t.cost}}const _r=JSON.stringify(At),Qe=256,Nr="Assertion failed: list_empty(&rt->gc_obj_list)";function Lr(e,...t){const r=t.map(String).join(" ");e&&r.includes(Nr)||console.error(...t)}function Dr(e,t=h.sandboxMemoryMaxBytes){const{variant:r,compiled:n}=e,i=Math.max(Qe,t>>>16);return async()=>{const a=new WebAssembly.Memory({initial:Qe,maximum:i});let s=0;const o=a.grow.bind(a);a.grow=u=>{try{return o(u)}catch(d){throw s++,d}};let l=!1;const c={printErr:(...u)=>Lr(l,...u)},f=await pr(mr(r,{wasmModule:await n(),wasmMemory:a,emscriptenModule:c}));return f.memory=a,f.memoryMaxBytes=i*65536,f.refusedGrowths=()=>s,f.expectFreeAbort=()=>{l=!0},f}}let ze=null;function Pt(){return ze??=fetch(Wt).then(async e=>{if(!e.ok)throw new Error(`The interpreter could not be loaded (HTTP ${e.status}).`);return WebAssembly.compile(await e.arrayBuffer())}),ze}function Fr(){return Pt()}function Br(){return Dr({variant:Vt,compiled:Pt})}const Hr="open-field",Jr="Open field",$r=32,Gr=32,Wr=["................................","................................","................................","........o.......................","....A...........................","................................","....................#...........","....................#...........","...o.....o..........#...........","................................","................................",".....................o..........","....................#...........",".............###....#...........",".............#......#...........",".............#..................","..................#.............","...........#......#.............","...........#....###.............","...........#....................","..........o.....................","................................","................................","...........#..........o.....o...","...........#....................","...........#....................","................................","...........................B....",".......................o........","................................","................................","................................"];var Ur={id:Hr,name:Jr,width:$r,height:Gr,rows:Wr};const Vr="corridor",Qr="Corridor",zr=40,qr=24,Yr=["............#..............#............","............#..............#............","............#...o......o...#............","............#..............#............","........................................","........................................","........................................","............#..............#............","......o.....#......##......#............","............#......##......#.....o......","............#......##......#............","...A.....o..#......##......#............","............#......##......#..o.....B...","............#......##......#............","......o.....#......##......#............","............#......##......#.....o......","............#..............#............","........................................","........................................","........................................","............#..............#............","............#...o......o...#............","............#..............#............","............#..............#............"];var Kr={id:Vr,name:Qr,width:zr,height:qr,rows:Yr};const Xr="ore-rush",Zr="Ore rush",en=32,tn=32,rn=["................................","................................","................................","................................","...........................B....","................................","........................o.......","................................","................................","..................#.............","..........#......###............","..........#...........o.........","........#.......................","........#.......................","........#..o...o..o.............","................................","................................",".............o..o...o..#........",".......................#........",".......................#........",".........o...........#..........","............###......#..........",".............#..................","................................","................................",".......o........................","................................","....A...........................","................................","................................","................................","................................"];var nn={id:Xr,name:Zr,width:en,height:tn,rows:rn};const Tt=[Ur,Kr,nn];Tt.map(e=>e.id);function an(e){const{width:t,height:r,rows:n}=e;if(n.length!==r||n.some(l=>l.length!==t))throw new Error(`map ${e.id}: rows do not match ${t}x${r}`);const i=new Uint8Array(t*r);let a=null,s=null;const o=[];for(let l=0;l<r;l++)for(let c=0;c<t;c++){const f=n[l][c];if(f==="#")i[l*t+c]=1;else if(f==="o")o.push({x:c,y:l});else if(f==="A")a={x:c,y:l};else if(f==="B")s={x:c,y:l};else if(f!==".")throw new Error(`map ${e.id}: unknown cell ${JSON.stringify(f)} at ${c},${l}`)}if(!a||!s)throw new Error(`map ${e.id}: needs bases A and B`);return{id:e.id,name:e.name,width:t,height:r,walls:i,bases:[a,s],nodes:o,text:JSON.stringify(e)}}const qe=new Map;function Et(e){let t=qe.get(e);if(!t){const r=Tt.find(n=>n.id===e);if(!r)throw new Error(`unknown map ${JSON.stringify(e)}`);t=an(r),qe.set(e,t)}return t}const sn=[1116352408,1899447441,3049323471,3921009573,961987163,1508970993,2453635748,2870763221,3624381080,310598401,607225278,1426881987,1925078388,2162078206,2614888103,3248222580,3835390401,4022224774,264347078,604807628,770255983,1249150122,1555081692,1996064986,2554220882,2821834349,2952996808,3210313671,3336571891,3584528711,113926993,338241895,666307205,773529912,1294757372,1396182291,1695183700,1986661051,2177026350,2456956037,2730485921,2820302411,3259730800,3345764771,3516065817,3600352804,4094571909,275423344,430227734,506948616,659060556,883997877,958139571,1322822218,1537002063,1747873779,1955562222,2024104815,2227730452,2361852424,2428436474,2756734187,3204031479,3329325298];function on(e){const t=[];for(let r=0;r<e.length;r++){let n=e.charCodeAt(r);if(n>=55296&&n<=56319&&r+1<e.length){const i=e.charCodeAt(r+1);i>=56320&&i<=57343?(n=65536+(n-55296<<10)+(i-56320),r++):n=65533}else n>=55296&&n<=57343&&(n=65533);n<128?t.push(n):n<2048?t.push(192|n>>6,128|n&63):n<65536?t.push(224|n>>12,128|n>>6&63,128|n&63):t.push(240|n>>18,128|n>>12&63,128|n>>6&63,128|n&63)}return Uint8Array.from(t)}function ln(e){const t=e.length*8,r=new Uint8Array(e.length+9+63>>6<<6);r.set(e),r[e.length]=128;const n=Math.floor(t*2**-32),i=new DataView(r.buffer);i.setUint32(r.length-8,n>>>0),i.setUint32(r.length-4,t>>>0);const a=[1779033703,3144134277,1013904242,2773480762,1359893119,2600822924,528734635,1541459225],s=new Uint32Array(64);for(let o=0;o<r.length;o+=64){for(let p=0;p<16;p++)s[p]=i.getUint32(o+p*4);for(let p=16;p<64;p++){const b=s[p-15],m=s[p-2],v=(b>>>7|b<<25)^(b>>>18|b<<14)^b>>>3,O=(m>>>17|m<<15)^(m>>>19|m<<13)^m>>>10;s[p]=s[p-16]+v+s[p-7]+O>>>0}let[l,c,f,u,d,w,S,T]=a;for(let p=0;p<64;p++){const b=(d>>>6|d<<26)^(d>>>11|d<<21)^(d>>>25|d<<7),m=d&w^~d&S,v=T+b+m+sn[p]+s[p]>>>0,O=(l>>>2|l<<30)^(l>>>13|l<<19)^(l>>>22|l<<10),G=l&c^l&f^c&f,C=O+G>>>0;T=S,S=w,w=d,d=u+v>>>0,u=f,f=c,c=l,l=v+C>>>0}a[0]=a[0]+l>>>0,a[1]=a[1]+c>>>0,a[2]=a[2]+f>>>0,a[3]=a[3]+u>>>0,a[4]=a[4]+d>>>0,a[5]=a[5]+w>>>0,a[6]=a[6]+S>>>0,a[7]=a[7]+T>>>0}return a.map(o=>o.toString(16).padStart(8,"0")).join("")}function he(e){return ln(on(e))}const _=["a","b"],Ct=["move","attack","attackMove","mine","build","train"],re=e=>e.endsWith("s")?e:`${e}s`,Y=e=>e.length<2?e.join(""):`${e.slice(0,-1).join(", ")} and ${e[e.length-1]}`,k=(e,t)=>Array.isArray(e)?e[t]:void 0,I=e=>typeof e=="string"?JSON.stringify(e.slice(0,20)):typeof e=="number"||typeof e=="boolean"||e===null?String(e):typeof e,Ye=(e,t)=>M(t)?F(e.state,t):void 0,un=Object.keys(h.units).filter(e=>h.units[e].moveTicks),cn=Object.keys(h.buildings).filter(e=>h.buildings[e].trains.length>0),fn={unknown_command:e=>Array.isArray(e)&&typeof e[0]=="string"?`${I(e[0])} is not a command; the commands are ${Y(Ct)}`:"it is not a command: a command is a list that starts with its name",bad_arg:e=>{const t=k(e,0);return t==="train"?"train needs a building id and a unit type: worker, marine or brute":t==="build"?"build needs a worker id, 'barracks' and the cell's x and y as whole numbers":t==="attack"?"attack needs your unit id and the target id as whole numbers":t==="mine"?"mine needs a worker id and a node id as whole numbers":`${typeof t=="string"?t:"the command"} needs a unit id, x and y as whole numbers`},unknown_id:e=>`there is no unit or building ${I(k(e,1))}`,not_owner:e=>`${I(k(e,1))} is not one of your units or buildings`,wrong_type:(e,t)=>{const r=k(e,0),n=Ye(t,k(e,1)),i=n?n.type:"that";return r==="train"?!n||x(n.type)?`a ${i} cannot train; ${Y(cn.map(re))} train units`:$(n)?`a ${i} trains only ${Y(h.buildings[n.type].trains.map(re))}`:`the ${i} is not finished yet`:r==="move"?`a ${i} cannot move; only ${Y(un.map(re))} move`:r==="mine"?`a ${i} cannot mine; only workers mine`:r==="build"?`a ${i} cannot build; only workers build`:`a ${i} cannot attack; only ${Y(Oe.map(re))} attack`},out_of_map:(e,t)=>{const r=k(e,0)==="build"?3:2;return`${I(k(e,r))}, ${I(k(e,r+1))} is outside the map, which is ${t.state.map.width} by ${t.state.map.height} (x and y from 0)`},bad_target:e=>k(e,0)==="mine"?`your side knows no ore node ${I(k(e,2))}`:`your side cannot see an enemy ${I(k(e,2))} now`,no_ore:e=>{const t=k(e,0)==="build"?"barracks":k(e,2),r=t==="barracks"?h.buildings.barracks.cost:typeof t=="string"&&x(t)?h.units[t].cost:null;return`a ${typeof t=="string"?t:"unit"} costs ${r??"more"} ore, more than you have`},blocked:e=>`the cell ${I(k(e,3))}, ${I(k(e,4))} is a wall or taken, as far as your side knows`,busy:(e,t)=>`the ${Ye(t,k(e,1))?.type??"building"} is already training a unit`,supply_full:()=>`you have ${h.maxUnitsPerPlayer} units, the most a player may have (units in training count)`,too_many:()=>`only the first ${It} commands of a tick are read`};function hn(e,t,r){return e==="superseded"||e==="unchanged"?null:fn[e](t,r)}const It=1e3,Z=[[0,-1],[1,0],[0,1],[-1,0]],jt=[...Z,[1,-1],[1,1],[-1,1],[-1,-1]],P=(e,t)=>Math.max(Math.abs(e.x-t.x),Math.abs(e.y-t.y)),M=e=>typeof e=="number"&&Number.isInteger(e),Ke=1e3,dn=360360,Xe=[Ke,Ke+dn];function pn(e,t){const r=e.nextIds[t];return e.nextIds[t]=r+1,r}function Mt(e,t){const r=Et(e),n={map:r,seed:t,tick:0,nextIds:[Xe[0],Xe[1]],ore:[h.startOre,h.startOre],entities:[],nodes:[],memory:[[],[]],obstacles:0,result:null};for(const s of[0,1])ce(n,s,"base",r.bases[s].x,r.bases[s].y);r.nodes.forEach((s,o)=>n.nodes.push({id:o+1,x:s.x,y:s.y,amount:h.nodeOre}));const i=[],a=r.bases[0];for(let s=1;i.length<h.startWorkers&&s<4;s++)for(let o=-s;o<=s&&i.length<h.startWorkers;o++)for(let l=-s;l<=s&&i.length<h.startWorkers;l++){if(Math.max(Math.abs(l),Math.abs(o))!==s)continue;const c={x:a.x+l,y:a.y+o},f={x:r.width-1-c.x,y:r.height-1-c.y};D(n,c)&&D(n,f)&&i.push(c)}for(const s of i)ce(n,0,"worker",s.x,s.y),ce(n,1,"worker",r.width-1-s.x,r.height-1-s.y);return Nt(n),n}function ce(e,t,r,n,i,a){const s={id:pn(e,t),side:t,type:r,x:n,y:i,hp:Rt(r).hp,order:{t:"idle"},moveCd:0,atkCd:0,carry:0,work:0,phase:0,built:r==="barracks"?0:1,training:null};return e.entities.push(s),Re.get(e.entities)?.set(s.id,s),x(r)||e.obstacles++,X(e,s,null,s),s}function $(e){return e.type==="barracks"?e.built>=h.buildings.barracks.buildTicks:!0}const ee=(e,t,r)=>t>=0&&r>=0&&t<e.map.width&&r<e.map.height,Ae=new WeakMap;function _e(e){let t=Ae.get(e);if(!t||t.obstacles!==e.obstacles){const{width:r,height:n}=e.map,i=new Uint8Array(r*n);i.set(e.map.walls);for(const a of e.nodes)i[a.y*r+a.x]=1;for(const a of e.entities)x(a.type)||(i[a.y*r+a.x]=1);t={obstacles:e.obstacles,blocked:i,occ:t?.occ??null},Ae.set(e,t)}return t}function mn(e){const t=_e(e);if(!t.occ){t.occ=new Int32Array(e.map.width*e.map.height);for(const r of e.entities)t.occ[r.y*e.map.width+r.x]=r.id}return t.occ}function X(e,t,r,n){const i=Ae.get(e);if(!i?.occ)return;const a=e.map.width;r&&i.occ[r.y*a+r.x]===t.id&&(i.occ[r.y*a+r.x]=0),n&&(i.occ[n.y*a+n.x]=t.id)}function D(e,t){return ee(e,t.x,t.y)&&_e(e).blocked[t.y*e.map.width+t.x]===0}function gn(e,t,r,n){if(!ee(e,r,n)||e.map.walls[n*e.map.width+r])return!1;for(const i of e.entities)if(!(x(i.type)||i.x!==r||i.y!==n)&&(i.side===t||z(e,t,i)))return!1;for(const i of e.memory[t])if(i.x===r&&i.y===n)return!1;return!0}function Ne(e,t,r){for(const n of e.memory[t])if(n.id===r)return n}function J(e,t,r){if(!ee(e,t,r))return;const n=mn(e)[r*e.map.width+t];return n?F(e,n):void 0}const Re=new WeakMap;function F(e,t){const r=e.entities;let n=Re.get(r);return(!n||n.size!==r.length)&&(n=new Map(r.map(i=>[i.id,i])),Re.set(r,n)),n.get(t)}function _t(e,t){for(const r of e.nodes)if(r.id===t)return r}function z(e,t,r){for(const n of e.entities)if(n.side===t&&P(n,r)<=Rt(n.type).vision)return!0;return!1}function Nt(e){for(const t of[0,1]){const r=[],n=new Map(e.memory[t].map(i=>[i.id,i]));for(const i of e.nodes)if(z(e,t,i))r.push({id:i.id,x:i.x,y:i.y,amount:i.amount,seen:e.tick});else{const a=n.get(i.id);a&&r.push(a)}for(const i of e.memory[t])e.nodes.some(a=>a.id===i.id)||z(e,t,i)||r.push(i);r.sort((i,a)=>i.id-a.id),e.memory[t]=r}}function g(e,t){return{ok:!1,reason:e,name:t}}function ne(e,t,r,n,i){if(!M(r))return g("bad_arg",n);const a=F(e,r);return a?a.side!==t?g("not_owner",n):i.includes(a.type)?a:g("wrong_type",n):g("unknown_id",n)}const ie=e=>"ok"in e;function yn(e,t,r){if(!Array.isArray(r)||typeof r[0]!="string")return g("unknown_command","");const n=r[0];if(!Ct.includes(n))return g("unknown_command",n.slice(0,20));if(n==="move"||n==="attackMove"){const s=ne(e,t,r[1],n,n==="move"?["worker","marine","brute"]:Oe);return ie(s)?s:!M(r[2])||!M(r[3])?g("bad_arg",n):ee(e,r[2],r[3])?{ok:!0,key:s.id,cmd:[n,s.id,r[2],r[3]]}:g("out_of_map",n)}if(n==="attack"){const s=ne(e,t,r[1],n,Oe);if(ie(s))return s;if(!M(r[2]))return g("bad_arg",n);const o=F(e,r[2]);return!o||o.side===t||!z(e,t,o)?g("bad_target",n):{ok:!0,key:s.id,cmd:["attack",s.id,o.id]}}if(n==="mine"){const s=ne(e,t,r[1],n,["worker"]);if(ie(s))return s;if(!M(r[2]))return g("bad_arg",n);const o=Ne(e,t,r[2]);return o?{ok:!0,key:s.id,cmd:["mine",s.id,o.id]}:g("bad_target",n)}if(n==="build"){const s=ne(e,t,r[1],n,["worker"]);if(ie(s))return s;if(r[2]!=="barracks"||!M(r[3])||!M(r[4]))return g("bad_arg",n);const o=r[3],l=r[4];if(!ee(e,o,l))return g("out_of_map",n);const c=J(e,o,l);if(!(c&&c.side===t&&c.type==="barracks"&&!$(c))){if(!gn(e,t,o,l))return g("blocked",n);if(e.ore[t]<h.buildings.barracks.cost)return g("no_ore",n)}return{ok:!0,key:s.id,cmd:["build",s.id,"barracks",o,l]}}if(!M(r[1]))return g("bad_arg",n);const i=F(e,r[1]);if(!i)return g("unknown_id",n);if(i.side!==t)return g("not_owner",n);const a=r[2];return typeof a!="string"||!x(a)?g("bad_arg",n):x(i.type)||!h.buildings[i.type].trains.includes(a)||!$(i)?g("wrong_type",n):i.training?g("busy",n):e.ore[t]<h.units[a].cost?g("no_ore",n):Le(e,t)>=h.maxUnitsPerPlayer?g("supply_full",n):{ok:!0,key:i.id,cmd:["train",i.id,a]}}function Le(e,t){let r=0;for(const n of e.entities)n.side===t&&(x(n.type)||n.training)&&r++;return r}function bn(e){switch(e[0]){case"move":return{t:"move",x:e[2],y:e[3]};case"attack":return{t:"attack",target:e[2]};case"attackMove":return{t:"attackMove",x:e[2],y:e[3]};case"mine":return{t:"mine",node:e[2]};case"build":return{t:"build",x:e[3],y:e[4]};default:return null}}function vn(e,t){if(e.t!==t.t)return!1;switch(e.t){case"idle":return!0;case"attack":return e.target===t.target;case"mine":return e.node===t.node;default:return e.x===t.x&&e.y===t.y}}function Ze(e,t,r,n){if(!r)return;const i=new Map,a=[];r.forEach((s,o)=>{if(o>=It){n.dropped.push({side:t,reason:"too_many",name:"",raw:s});return}const l=yn(e,t,s);if(!l.ok){n.dropped.push({side:t,reason:l.reason,name:l.name,raw:s});return}l.raw=s;const c=i.get(l.key);c?n.dropped.push({side:t,reason:"superseded",name:c.cmd[0],raw:c.raw}):a.push(l.key),i.set(l.key,l)});for(const s of a){const o=i.get(s),l=F(e,s);if(o.cmd[0]==="train"){const f=o.cmd[2];if(e.ore[t]<h.units[f].cost){n.dropped.push({side:t,reason:"no_ore",name:"train",raw:o.raw});continue}if(Le(e,t)>=h.maxUnitsPerPlayer){n.dropped.push({side:t,reason:"supply_full",name:"train",raw:o.raw});continue}e.ore[t]-=h.units[f].cost,l.training={type:f,left:h.units[f].buildTicks},n.accepted[t].push(o.cmd);continue}const c=bn(o.cmd);if(vn(l.order,c)){n.dropped.push({side:t,reason:"unchanged",name:o.cmd[0],raw:o.raw});continue}l.order=c,c.t==="mine"&&(l.phase=l.carry>=h.units.worker.carry?2:0,l.work=0),n.accepted[t].push(o.cmd)}}let ae=null;function et(e,t,r){const{width:n,height:i}=e.map,a=n*i;(!ae||ae.size<a)&&(ae={size:a,dist:new Int32Array(a),stamp:new Int32Array(a),qx:new Int32Array(a),qy:new Int32Array(a),gen:0});const s=ae;s.gen>=2147483647&&(s.stamp.fill(0),s.gen=0),s.gen++;const o=s.gen,{dist:l,stamp:c,qx:f,qy:u}=s,d=_e(e).blocked,w=t.y*n+t.x;let S=0,T=0,p=-1;for(const m of r){const v=m.y*n+m.x;d[v]||c[v]===o||(c[v]=o,l[v]=0,f[T]=m.x,u[T++]=m.y,v===w&&(p=0))}for(;S<T;){const m=f[S],v=u[S++],O=l[v*n+m];if(p>=0&&O>=p)break;for(const[G,C]of Z){const y=m+G,W=v+C;if(y<0||W<0||y>=n||W>=i)continue;const A=W*n+y;d[A]||c[A]===o||(c[A]=o,l[A]=O+1,f[T]=y,u[T++]=W,A===w&&p<0&&(p=O+1))}}const b=(m,v)=>{if(m<0||v<0||m>=n||v>=i)return-1;const O=v*n+m;return c[O]===o?l[O]:-1};return{here:b(t.x,t.y),nb:[b(t.x,t.y-1),b(t.x+1,t.y),b(t.x,t.y+1),b(t.x-1,t.y)]}}function B(e,t){const r=[];for(const[n,i]of jt){const a={x:t.x+n,y:t.y+i};D(e,a)&&r.push(a)}return r}function tt(e,t){const r=[];return t.here<=0||Z.forEach(([n,i],a)=>{t.nb[a]===t.here-1&&r.push({x:e.x+n,y:e.y+i})}),r}function wn(e,t,r){if(r.length===0)return null;const n=et(e,t,r);if(n.here===0)return{x:t.x,y:t.y};if(n.here===-1){for(let a=0;a<4;a++){const[s,o]=Z[a];if(n.nb[a]>=0&&!J(e,t.x+s,t.y+o))return{x:t.x+s,y:t.y+o}}return null}const i=tt(t,n);for(const a of i)if(!J(e,a.x,a.y))return a;for(const a of i){const s=J(e,a.x,a.y);if(s.side!==t.side||!x(s.type))continue;if(s.order.t==="idle")return{swap:s,x:a.x,y:a.y};if(s.moveCd>0)continue;const o=De(e,s);if(!(!o||o.length===0)&&tt(s,et(e,s,o)).some(l=>l.x===t.x&&l.y===t.y))return{swap:s,x:a.x,y:a.y}}for(let a=0;a<4;a++){const[s,o]=Z[a],l={x:t.x+s,y:t.y+o};if(n.nb[a]>=0&&n.nb[a]<=n.here&&!J(e,l.x,l.y)&&D(e,l))return l}return"wait"}function Lt(e,t,r){let n=null,i=1/0;for(const a of e.entities){if(a.side===t.side||a.hp<=0)continue;const s=P(t,a);s<=r&&s<i&&(n=a,i=s)}return n}function de(e,t){return e.entities.find(r=>r.side===t&&r.type==="base")}function De(e,t){const r=t.order;switch(r.t){case"idle":return null;case"move":return t.x===r.x&&t.y===r.y?(t.order={t:"idle"},null):D(e,r)?[{x:r.x,y:r.y}]:P(t,r)<=1?(t.order={t:"idle"},null):B(e,r);case"attackMove":{const n=h.units[t.type].range;return Lt(e,t,n)?null:t.x===r.x&&t.y===r.y?(t.order={t:"idle"},null):D(e,r)?[{x:r.x,y:r.y}]:P(t,r)<=1?(t.order={t:"idle"},null):B(e,r)}case"attack":{const n=F(e,r.target);return!n||n.hp<=0||!z(e,t.side,n)?(t.order={t:"idle"},null):P(t,n)<=h.units[t.type].range?null:B(e,n)}case"mine":{if(t.phase===2){const i=de(e,t.side);return i?P(t,i)<=1?null:B(e,i):(t.order={t:"idle"},null)}const n=_t(e,r.node);if(!n){if(t.carry>0)return t.phase=2,De(e,t);const i=Ne(e,t.side,r.node);return i?B(e,i):(t.order={t:"idle"},null)}return P(t,n)<=1?null:(t.phase=0,B(e,n))}case"build":return P(t,r)===1?null:B(e,r)}}function kn(e){for(const t of e.entities){if(!x(t.type))continue;t.moveCd>0&&t.moveCd--;const r=De(e,t);if(!r||t.moveCd>0)continue;const n=wn(e,t,r);if(n===null){t.order.t!=="mine"&&t.order.t!=="attack"&&(t.order={t:"idle"});continue}if(n==="wait"||n.x===t.x&&n.y===t.y)continue;const i={x:t.x,y:t.y};if("swap"in n){const a=n.swap;a.x=i.x,a.y=i.y,a.moveCd=h.units[a.type].moveTicks,t.x=n.x,t.y=n.y,X(e,a,null,a),X(e,t,null,t)}else t.x=n.x,t.y=n.y,X(e,t,i,t);t.moveCd=h.units[t.type].moveTicks}}function xn(e){for(const t of e.entities){if(t.type!=="marine"&&t.type!=="brute"||(t.atkCd>0&&t.atkCd--,t.atkCd>0))continue;const r=h.units[t.type],n=r.range;let i=null;if(t.order.t==="attack"){const a=F(e,t.order.target);a&&a.hp>0&&P(t,a)<=n&&(i=a)}else t.order.t!=="move"&&(i=Lt(e,t,n));i&&(i.hp-=r.damage,t.atkCd=r.cooldown)}}function Sn(e){const t=h.units.worker.carry,r=h.units.worker.mineTicks;for(const n of e.entities){if(n.type!=="worker")continue;const i=n.order;if(i.t==="mine"){if(n.phase===2){const s=de(e,n.side);s&&P(n,s)<=1&&(e.ore[n.side]+=n.carry,n.carry=0,n.phase=0,Ne(e,n.side,i.node)||(n.order={t:"idle"}));continue}const a=_t(e,i.node);if(!a||P(n,a)>1)continue;if(n.phase=1,n.work++,n.work>=r){const s=Math.min(t-n.carry,a.amount);n.carry+=s,a.amount-=s,n.work=0,n.phase=2}}else if(i.t==="build"){if(P(n,i)!==1)continue;const a=J(e,i.x,i.y);if(!a){if(!D(e,i)||e.ore[n.side]<h.buildings.barracks.cost){n.order={t:"idle"};continue}e.ore[n.side]-=h.buildings.barracks.cost,Dt(e,n.side,"barracks",i.x,i.y);continue}if(a.side!==n.side||a.type!=="barracks"||$(a)){if(x(a.type))continue;n.order={t:"idle"};continue}a.built++,$(a)&&(n.order={t:"idle"})}}}function Dt(e,t,r,n,i){return ce(e,t,r,n,i)}function On(e){const t=[];for(const r of e.entities){if(!r.training||(r.training.left>0&&r.training.left--,r.training.left>0))continue;let n=null;for(const[i,a]of jt){const s={x:r.x+i,y:r.y+a};if(D(e,s)&&!J(e,s.x,s.y)&&!t.some(([,,o])=>o.x===s.x&&o.y===s.y)){n=s;break}}n&&(t.push([r.side,r.training.type,n]),r.training=null)}for(const[r,n,i]of t)Dt(e,r,n,i.x,i.y)}function An(e){const t=e.entities.length,r=e.entities.filter(i=>!x(i.type)).length;for(const i of e.entities)i.hp<=0&&X(e,i,i,null);e.entities=e.entities.filter(i=>i.hp>0),e.entities.length!==t&&e.entities.filter(i=>!x(i.type)).length!==r&&e.obstacles++;const n=e.nodes.length;e.nodes=e.nodes.filter(i=>i.amount>0),e.nodes.length!==n&&e.obstacles++}function rt(e,t){let r=e.ore[t];for(const n of e.entities)n.side===t&&(x(n.type)?r+=h.units[n.type].cost:n.type==="barracks"&&$(n)&&(r+=h.buildings.barracks.cost));return r}function Rn(e){const t=de(e,0),r=de(e,1);if(!t||!r){const n=!t&&!r?"draw":t?"a":"b";e.result={winner:n,reason:"base",ticks:e.tick,forfeit:null,forfeitReason:null,value:null};return}if(e.tick>=h.tickCap){const n=[rt(e,0),rt(e,1)],i=n[0]===n[1]?"draw":n[0]>n[1]?"a":"b";e.result={winner:i,reason:"cap",ticks:e.tick,forfeit:null,forfeitReason:null,value:n}}}const Pn=e=>(e&1)===0?0:1;function Fe(e,t,r){const n={accepted:[[],[]],dropped:[]};if(e.result)return n;const i=Pn(e.tick),a=[t,r];return Ze(e,i,a[i],n),Ze(e,1-i,a[1-i],n),kn(e),xn(e),Sn(e),On(e),An(e),e.tick++,Nt(e),Rn(e),n}function Pe(e,t,r){e.result||(e.result={winner:_[1-t],reason:"forfeit",ticks:e.tick,forfeit:_[t],forfeitReason:r,value:null})}function Ft(e,t){if(e.result)return;const r=t[0]==="memory"||t[1]==="memory"?"memory":"fuel";e.result={winner:"draw",reason:"forfeit",ticks:e.tick,forfeit:"both",forfeitReason:r,value:null}}function Te(e){return{map:e.map,seed:e.seed,tick:e.tick,nextIds:[e.nextIds[0],e.nextIds[1]],ore:[e.ore[0],e.ore[1]],entities:e.entities.map(t=>({...t,order:{...t.order},training:t.training?{...t.training}:null})),nodes:e.nodes.map(t=>({...t})),memory:[e.memory[0].map(t=>({...t})),e.memory[1].map(t=>({...t}))],obstacles:e.obstacles,result:e.result?{...e.result,value:e.result.value?[e.result.value[0],e.result.value[1]]:null}:null}}function Tn(e){switch(e.t){case"idle":return["idle"];case"attack":return["attack",e.target];case"mine":return["mine",e.node];default:return[e.t,e.x,e.y]}}function En(e){return JSON.stringify([e.map.id,e.seed,e.tick,e.nextIds,e.ore,e.entities.map(t=>[t.id,t.side,t.type,t.x,t.y,t.hp,Tn(t.order),t.moveCd,t.atkCd,t.carry,t.work,t.phase,t.built,t.training?[t.training.type,t.training.left]:null]),e.nodes.map(t=>[t.id,t.x,t.y,t.amount]),e.memory.map(t=>t.map(r=>[r.id,r.x,r.y,r.amount,r.seen])),e.result])}function Bt(e){return he(En(e))}var Cn=`// Idle: does nothing at all.
function onTick(view, api) {}
`,In=`// Rusher: a few workers on the nearest ore, one barracks, then marines, and attack early.
var info = null;
var attackSize = 0;
var attacking = false;
var tries = 0;

function onStart(i) { info = i; }

function dist(a, b) { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)); }

function sign(v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }

function nearestNode(view, p) {
  var best = null, bestD = 1e9;
  for (var i = 0; i < view.nodes.length; i++) {
    var n = view.nodes[i];
    var d = dist(n, p);
    if (n.amount > 0 && d < bestD) { best = n; bestD = d; }
  }
  return best;
}

function isFree(view, x, y) {
  if (!info || x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1) return false;
  if (info.map.walls[y][x] === '#') return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].x === x && lists[l][i].y === y) return false;
  return true;
}

function onTick(view, api) {
  if (!attackSize) attackSize = 4 + api.random(3);
  var base = null, barracks = [], workers = [], army = [];
  for (var i = 0; i < view.buildings.length; i++) { var b = view.buildings[i]; if (b.type === 'base') base = b; else barracks.push(b); }
  for (var j = 0; j < view.units.length; j++) { var u = view.units[j]; if (u.type === 'worker') workers.push(u); else army.push(u); }
  if (!base) return;
  var node = nearestNode(view, base);

  var builder = null;
  for (var w = 0; w < workers.length; w++) if (workers[w].order.type === 'build') builder = workers[w];
  if (barracks.length === 0 && !builder && view.ore >= 150 && workers.length) {
    var dx = sign(info.enemyStart.x - base.x), dy = sign(info.enemyStart.y - base.y);
    var spots = [[3 * dx, 3 * dy], [3 * dx, 2 * dy], [2 * dx, 3 * dy], [4 * dx, 2 * dy], [2 * dx, 4 * dy], [4 * dx, 4 * dy]];
    var s = spots[tries % spots.length];
    tries++;
    if (isFree(view, base.x + s[0], base.y + s[1])) { builder = workers[0]; api.build(builder.id, 'barracks', base.x + s[0], base.y + s[1]); }
  }
  for (var k = 0; k < barracks.length; k++) {
    var site = barracks[k];
    if (!site.done && !builder && workers.length) { builder = workers[0]; api.build(builder.id, 'barracks', site.x, site.y); }
  }
  for (var m = 0; m < workers.length; m++) {
    var wk = workers[m];
    if (wk === builder || !node) continue;
    if (wk.order.type !== 'mine') api.mine(wk.id, node.id);
  }

  if (!base.training && workers.length < 5 && view.ore >= 50) api.train(base.id, 'worker');
  for (var r = 0; r < barracks.length; r++) {
    var bk = barracks[r];
    if (bk.done && !bk.training && view.ore >= 75) api.train(bk.id, 'marine');
  }

  if (army.length >= attackSize) attacking = true;
  for (var a = 0; a < army.length; a++) {
    var unit = army[a];
    if (attacking) { if (unit.order.type === 'idle') api.attackMove(unit.id, info.enemyStart.x, info.enemyStart.y); }
    else if (unit.order.type === 'idle' && dist(unit, base) > 4) api.attackMove(unit.id, base.x + 2 * sign(info.enemyStart.x - base.x), base.y + 2 * sign(info.enemyStart.y - base.y));
  }
}
`,jn=`// Scout and counter: one worker looks at the enemy's base early; the barracks then trains what beats what it saw.
// Brutes against marines, marines against brutes; having seen both, a brute for each marine seen and a marine for
// each brute; marines until it has seen any.
var info = null;
var scoutId = -1;
var scoutSent = -1;
var seenMarines = {}, seenBrutes = {};
var nMarines = 0, nBrutes = 0;
var made = 0;
var attacking = false;
var tries = 0;

function onStart(i) { info = i; }

function dist(a, b) { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)); }

function sign(v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }

function nearestNode(view, p) {
  var best = null, bestD = 1e9;
  for (var i = 0; i < view.nodes.length; i++) {
    var n = view.nodes[i];
    var d = dist(n, p);
    if (n.amount > 0 && d < bestD) { best = n; bestD = d; }
  }
  return best;
}

function isFree(view, x, y) {
  if (!info || x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1) return false;
  if (info.map.walls[y][x] === '#') return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].x === x && lists[l][i].y === y) return false;
  return true;
}

// The cell the scout heads for: five cells short of the enemy's base, on the way from its own, so it sees the base.
function lookout(base) {
  var e = info.enemyStart;
  var x = e.x - 5 * sign(e.x - base.x), y = e.y - 5 * sign(e.y - base.y);
  for (var r = 0; r < 4; r++) {
    for (var dx = -r; dx <= r; dx++) for (var dy = -r; dy <= r; dy++) {
      var cx = x + dx, cy = y + dy;
      if (cx >= 0 && cy >= 0 && cx < info.map.width && cy < info.map.height && info.map.walls[cy][cx] !== '#') return { x: cx, y: cy };
    }
  }
  return { x: e.x, y: e.y };
}

// What beats what was seen: brutes against marines, marines against brutes; with both, brutes and marines in the
// ratio of the marines and brutes it saw (a brute for each marine seen, a marine for each brute).
function counter(army) {
  if (nMarines && !nBrutes) return 'brute';
  if (nBrutes && !nMarines) return 'marine';
  if (nMarines && nBrutes) {
    var b = 0, m = 0;
    for (var i = 0; i < army.length; i++) { if (army[i].type === 'brute') b++; else m++; }
    return b * nBrutes <= m * nMarines ? 'brute' : 'marine';
  }
  return 'marine';
}

function onTick(view, api) {
  for (var s = 0; s < view.enemies.length; s++) {
    var en = view.enemies[s];
    if (en.type === 'marine' && !seenMarines[en.id]) { seenMarines[en.id] = 1; nMarines++; }
    if (en.type === 'brute' && !seenBrutes[en.id]) { seenBrutes[en.id] = 1; nBrutes++; }
  }
  var base = null, barracks = [], workers = [], army = [], scout = null;
  for (var i = 0; i < view.buildings.length; i++) { var b = view.buildings[i]; if (b.type === 'base') base = b; else barracks.push(b); }
  for (var j = 0; j < view.units.length; j++) {
    var u = view.units[j];
    if (u.id === scoutId) scout = u;
    else if (u.type === 'worker') workers.push(u);
    else army.push(u);
  }
  if (!base) return;

  // A scout at the start, and another if it died before anything was seen, at most every 500 ticks.
  if (!scout && workers.length > 1 && (scoutSent < 0 || (!nMarines && !nBrutes && view.tick - scoutSent >= 500))) {
    scout = workers.shift();
    scoutId = scout.id;
    scoutSent = view.tick;
  }
  if (scout) {
    var spot = lookout(base);
    if (scout.order.type !== 'move' || scout.order.x !== spot.x || scout.order.y !== spot.y) {
      if (scout.x !== spot.x || scout.y !== spot.y) api.move(scout.id, spot.x, spot.y);
    }
  }

  var node = nearestNode(view, base);
  var builder = null;
  for (var w = 0; w < workers.length; w++) if (workers[w].order.type === 'build') builder = workers[w];
  if (barracks.length < 2 && !builder && view.ore >= 150 && workers.length >= 3) {
    var dx = sign(info.enemyStart.x - base.x), dy = sign(info.enemyStart.y - base.y);
    var spots = [[3 * dx, 2 * dy], [2 * dx, 3 * dy], [3 * dx, -dy], [-dx, 3 * dy], [4 * dx, 2 * dy], [2 * dx, 4 * dy]];
    var p = spots[tries % spots.length];
    tries++;
    if (isFree(view, base.x + p[0], base.y + p[1])) { builder = workers[0]; api.build(builder.id, 'barracks', base.x + p[0], base.y + p[1]); }
  }
  for (var k = 0; k < barracks.length; k++) {
    var site = barracks[k];
    if (!site.done && !builder && workers.length) { builder = workers[0]; api.build(builder.id, 'barracks', site.x, site.y); }
  }
  for (var m = 0; m < workers.length; m++) {
    var wk = workers[m];
    if (wk === builder || !node) continue;
    if (wk.order.type !== 'mine') api.mine(wk.id, node.id);
  }

  if (!base.training && workers.length < 6 && view.ore >= 50) api.train(base.id, 'worker');
  // What this tick trains counts toward the mix as it is chosen, so two free barracks follow the ratio too.
  var mix = army.slice();
  for (var r = 0; r < barracks.length; r++) {
    var bk = barracks[r];
    if (!bk.done || bk.training) continue;
    var kind = counter(mix);
    if (view.ore >= (kind === 'brute' ? 125 : 75)) { api.train(bk.id, kind); made++; mix.push({ type: kind }); }
  }

  if (army.length >= 6) attacking = true;
  for (var a = 0; a < army.length; a++) {
    var unit = army[a];
    if (attacking) { if (unit.order.type === 'idle') api.attackMove(unit.id, info.enemyStart.x, info.enemyStart.y); }
    else if (unit.order.type === 'idle' && dist(unit, base) > 4) api.attackMove(unit.id, base.x + 2 * sign(info.enemyStart.x - base.x), base.y + 2 * sign(info.enemyStart.y - base.y));
  }
}
`,Mn=`// Turtler: ten workers, two barracks, brutes and marines that guard the base, then one big attack late.
var info = null;
var attackTick = 0;
var attacking = false;
var tries = 0;
var nextUnit = 0;

function onStart(i) { info = i; }

function dist(a, b) { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)); }

function sign(v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }

function nearestNode(view, p, skip) {
  var best = null, bestD = 1e9;
  for (var i = 0; i < view.nodes.length; i++) {
    var n = view.nodes[i];
    var d = dist(n, p) + (n.id === skip ? 3 : 0);
    if (n.amount > 0 && d < bestD) { best = n; bestD = d; }
  }
  return best;
}

function isFree(view, x, y) {
  if (!info || x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1) return false;
  if (info.map.walls[y][x] === '#') return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].x === x && lists[l][i].y === y) return false;
  return true;
}

function onTick(view, api) {
  if (!attackTick) attackTick = 1500 + api.random(200);
  var base = null, barracks = [], workers = [], army = [];
  for (var i = 0; i < view.buildings.length; i++) { var b = view.buildings[i]; if (b.type === 'base') base = b; else barracks.push(b); }
  for (var j = 0; j < view.units.length; j++) { var u = view.units[j]; if (u.type === 'worker') workers.push(u); else army.push(u); }
  if (!base) return;
  var dx = sign(info.enemyStart.x - base.x), dy = sign(info.enemyStart.y - base.y);

  var builder = null;
  for (var w = 0; w < workers.length; w++) if (workers[w].order.type === 'build') builder = workers[w];
  var allDone = true;
  for (var k = 0; k < barracks.length; k++) {
    var site = barracks[k];
    if (!site.done) { allDone = false; if (!builder && workers.length) { builder = workers[0]; api.build(builder.id, 'barracks', site.x, site.y); } }
  }
  var wantBarracks = workers.length >= 8 ? 2 : 0;
  if (barracks.length < wantBarracks && allDone && !builder && view.ore >= 150 && workers.length) {
    var spots = [[2 * dx, -2 * dy], [-2 * dx, 2 * dy], [3 * dx, -dy], [-dx, 3 * dy], [3 * dx, 0], [0, 3 * dy]];
    var s = spots[tries % spots.length];
    tries++;
    if (isFree(view, base.x + s[0], base.y + s[1])) { builder = workers[workers.length - 1]; api.build(builder.id, 'barracks', base.x + s[0], base.y + s[1]); }
  }

  var first = nearestNode(view, base, -1);
  for (var m = 0; m < workers.length; m++) {
    var wk = workers[m];
    if (wk === builder) continue;
    if (wk.order.type !== 'mine') {
      var n = m % 2 === 0 || !first ? first : nearestNode(view, base, first.id);
      if (n) api.mine(wk.id, n.id);
    }
  }
  if (!base.training && workers.length < 10 && view.ore >= 50) api.train(base.id, 'worker');
  for (var r = 0; r < barracks.length; r++) {
    var bk = barracks[r];
    var kind = nextUnit % 2 === 0 ? 'brute' : 'marine';
    var cost = kind === 'brute' ? 125 : 75;
    if (bk.done && !bk.training && view.ore >= cost && workers.length >= 8) { api.train(bk.id, kind); nextUnit++; }
  }

  var threat = null;
  for (var e = 0; e < view.enemies.length; e++) if (dist(view.enemies[e], base) <= 10) { threat = view.enemies[e]; break; }
  if (army.length >= 12 || view.tick >= attackTick) attacking = true;
  for (var a = 0; a < army.length; a++) {
    var unit = army[a];
    if (attacking) { if (unit.order.type === 'idle') api.attackMove(unit.id, info.enemyStart.x, info.enemyStart.y); }
    else if (threat) { if (unit.order.type !== 'attackMove' || unit.order.x !== threat.x || unit.order.y !== threat.y) api.attackMove(unit.id, threat.x, threat.y); }
    else if (unit.order.type === 'idle' && dist(unit, base) > 3) api.attackMove(unit.id, base.x + 2 * dx, base.y + 2 * dy);
  }
}
`;const _n=[{key:"idle",name:"Idle",blurb:"does nothing",source:Cn},{key:"rusher",name:"Rusher",blurb:"workers, then marines at once, attacks early",source:In},{key:"turtler",name:"Turtler",blurb:"economy first, defends, attacks late",source:Mn},{key:"scout",name:"Scout and counter",blurb:"looks at your base, then trains what beats what it saw",source:jn}];function Nn(e){return _n.find(t=>t.key===e)}function Ht(e){return he(`${_r}
${Et(e).text}`)}const Ln=50;class Dn{snapshots=[];byTick=new Map;last;replay;constructor(t,r){this.replay=t,this.snapshots=r;for(const n of t.ticks)this.byTick.set(n[0],n);this.last=t.result.ticks}at(t){const r=Math.max(0,Math.min(this.last,Math.trunc(t)));let n=this.snapshots.length-1;for(;n>0&&this.snapshots[n].tick>r;)n--;const i=Te(this.snapshots[n]);for(;i.tick<r;)Fn(i,this.byTick.get(i.tick));return r===this.last&&this.replay.result.reason==="forfeit"&&Jt(i,this.replay.result),i}}function Fn(e,t){Fe(e,t?t[1]:null,t?t[2]:null)}function Jt(e,t){if(e.result||!t.forfeit)return;const r=t.forfeitReason??"fuel";t.forfeit==="both"?Ft(e,[r,r]):_.includes(t.forfeit)&&Pe(e,_.indexOf(t.forfeit),r)}const nt=e=>Array.isArray(e)&&e.length===2&&Number.isInteger(e[0])&&Number.isInteger(e[1]),it=e=>{const t=e;return!!t&&typeof t=="object"&&typeof t.name=="string"&&(t.house===null||typeof t.house=="string")&&typeof t.sha256=="string"};function Bn(e){const t=e;if(!t||typeof t!="object"||t.v!==1||typeof t.mapId!="string"||!Number.isInteger(t.seed)||!Array.isArray(t.ticks)||!it(t.a)||!it(t.b)||typeof t.rulesSha256!="string")return!1;const r=t.result;return!(!r||typeof r!="object"||!Number.isInteger(r.ticks)||!nt(r.overBudget)||!nt(r.errors)||typeof r.finalStateHash!="string"||t.logs!==void 0&&!(Array.isArray(t.logs)&&t.logs.every(n=>Array.isArray(n)&&Number.isInteger(n[0])&&(n[1]==="a"||n[1]==="b")&&typeof n[2]=="string"))||t.errors!==void 0&&!(Array.isArray(t.errors)&&t.errors.every(n=>Array.isArray(n)&&Number.isInteger(n[0])&&(n[1]==="a"||n[1]==="b")&&typeof n[2]=="string"&&(n[3]===null||Number.isInteger(n[3]))))||t.logCut!==void 0&&!(Array.isArray(t.logCut)&&t.logCut.length===2&&t.logCut.every(n=>typeof n=="boolean")))}function Hn(e){if(!Bn(e))return{ok:!1,reason:"format",message:"This is not a Bot Ladder replay."};let t;try{t=Ht(e.mapId)}catch{return{ok:!1,reason:"rules",message:"This replay was made with other rules"}}if(e.rulesSha256!==t)return{ok:!1,reason:"rules",message:"This replay was made with other rules"};const r=Mt(e.mapId,e.seed),n=[Te(r)],i=new Map;for(const o of e.ticks){if(!Array.isArray(o)||!Number.isInteger(o[0])||!Array.isArray(o[1])||!Array.isArray(o[2])||i.has(o[0]))return{ok:!1,reason:"format",message:"This replay is damaged."};i.set(o[0],o)}const a=e.result.ticks;if(a<0||a>1e5)return{ok:!1,reason:"format",message:"This replay is damaged."};for(;r.tick<a&&!r.result;){const o=i.get(r.tick),l=Fe(r,o?o[1]:null,o?o[2]:null);if(o&&(l.accepted[0].length!==o[1].length||l.accepted[1].length!==o[2].length))return{ok:!1,reason:"mismatch",message:"This replay was made with other rules"};r.tick%Ln===0&&n.push(Te(r))}e.result.reason==="forfeit"&&Jt(r,e.result);const s=r.result;return!s||s.winner!==e.result.winner||s.reason!==e.result.reason||s.ticks!==a||Bt(r)!==e.result.finalStateHash?{ok:!1,reason:"mismatch",message:"This replay was made with other rules"}:{ok:!0,states:new Dn(e,n),final:r}}const Jn=1,$n=8,Gn={roundMatchCap:300,dailyMatchBudget:600},Wn={charsPerStep:4,comparisonsPerStep:16,jsonCharsPerStep:1,stepsPerItem:3,bytesPerStep:256,conversionsPerStep:2,charsPerRemovedMatch:2,charsPerDollarRef:1,charsPerGroupsObject:8,charsPerNamedGroup:16,charsPerCapture:2,charsPerIndices:32,charsPerIndexPair:16,compile:{property:1800,propertyCaseless:8e3,stringProperty:12e4,range:1400,wideRange:4800,stringsCaseless:1e3,stringPropertyPlace:2500},text:{normalizeAscii:{nfc:1,nfd:2,nfkc:6,nfkd:2},normalizeLow:{nfc:10,nfd:3,nfkc:32,nfkd:8},normalizeOther:{nfc:45,nfd:20,nfkc:200,nfkd:60},marksOrderedPerStep:20,compareAscii:1,compareLow:22,compareOther:32,compareMarksPerStep:8,caseMapLow:1.5,caseMapOther:6}};var Un={version:Jn,runOnUnits:$n,ladder:Gn,nativeFuel:Wn};const $t=Un,Vn=[{name:"move",signature:"api.move(unitId, x, y)",doc:"Walk a unit to a cell (or next to it, when the cell is a wall, a building or a node). It ignores enemies on the way."},{name:"attack",signature:"api.attack(unitId, targetId)",doc:"A marine or brute chases an enemy it can see and attacks it until it dies or goes out of sight."},{name:"attackMove",signature:"api.attackMove(unitId, x, y)",doc:"A marine or brute walks to a cell and stops to fight any enemy that comes in range."},{name:"mine",signature:"api.mine(workerId, nodeId)",doc:"A worker mines an ore node it has seen, carries the ore to your base and goes back, until the node is empty."},{name:"build",signature:"api.build(workerId, 'barracks', x, y)",doc:"A worker walks next to a free cell, pays for a barracks there and builds it. Another build on the same cell resumes a site."},{name:"train",signature:"api.train(buildingId, 'worker' | 'marine' | 'brute')",doc:"A finished base trains workers; a finished barracks trains marines and brutes. One at a time; the cost is paid at the start."},{name:"random",signature:"api.random(n)",doc:"A whole number from 0 to n - 1, from a source seeded by the match. The only randomness a bot has."},{name:"log",signature:"api.log(...values)",doc:"A line for the bot console of practice matches (at most 200 lines a match, 200 characters a line)."}],Qn=Vn.map(e=>e.name),zn=`function (AP, rapply, defProp, isArr, ArrayC, Obj, Str, mfloor, symSpecies, symSpreadable, TypeErr, RangeErr) {
  'use strict';
  var MAX = 9007199254740991;
  function toObj(v) { if (v === null || v === undefined) throw new TypeErr('Array.prototype method called on null or undefined'); return Obj(v); }
  function toInt(v) { var n = +v; if (n !== n || n === 0) return 0; if (n === Infinity || n === -Infinity) return n; return n < 0 ? -mfloor(-n) : mfloor(n); }
  function toLen(v) { var n = toInt(v); return n <= 0 ? 0 : n > MAX ? MAX : n; }
  function lenOf(o) { return toLen(o.length); }
  function rel(v, len) { var n = toInt(v); if (n === -Infinity) return 0; if (n < 0) return len + n < 0 ? 0 : len + n; return n < len ? n : len; }
  function toStr(v) { if (typeof v === 'symbol') throw new TypeErr('Cannot convert a Symbol value to a string'); return Str(v); }
  function callable(f) { if (typeof f !== 'function') throw new TypeErr(Str(typeof f) + ' is not a function'); return f; }
  // One descriptor for every element defined, with no prototype (a bot's Object.prototype.get cannot turn it into an accessor).
  // map and filter set D.value and call defProp inline: a call of put is one more step of fuel an element.
  var D = Obj.create(null); D.writable = true; D.enumerable = true; D.configurable = true;
  /** The callback with its thisArg, chosen once a call: a test inside the loop would be one more step of fuel an element. */
  function bound(cb, t) { return t === undefined ? cb : function (a, b, c) { return rapply(cb, t, [a, b, c]); }; }
  function put(A, k, v) { D.value = v; defProp(A, k, D); D.value = undefined; }
  function arrayCreate(n) { if (n > 4294967295) throw new RangeErr('Invalid array length'); return new ArrayC(n); }
  function speciesCreate(O, n) {
    if (!isArr(O)) return arrayCreate(n);
    var C = O.constructor;
    if (C !== null && (typeof C === 'object' || typeof C === 'function')) { C = C[symSpecies]; if (C === null) C = undefined; }
    if (C === undefined) return arrayCreate(n);
    if (typeof C !== 'function') throw new TypeErr('The species of an array is not a constructor');
    return new C(n);
  }
  function setLength(A, n) { A.length = n; }
  function flatten(target, source, sourceLen, start, depth, mapper, thisArg) {
    var t = start;
    for (var i = 0; i < sourceLen; i++) {
      if (!(i in source)) continue;
      var el = source[i];
      if (mapper) el = thisArg === undefined ? mapper(el, i, source) : rapply(mapper, thisArg, [el, i, source]);
      if (depth > 0 && isArr(el)) t = flatten(target, el, lenOf(el), t, depth - 1);
      else { if (t >= MAX) throw new TypeErr('The array is too long'); put(target, t, el); t++; }
    }
    return t;
  }
  var m = {
    includes: function includes(search) {
      var O = toObj(this), len = lenOf(O);
      if (len === 0) return false;
      var n = toInt(arguments[1]);
      if (n === Infinity) return false;
      var k = n >= 0 ? n : len + n < 0 ? 0 : len + n;
      if (search === search) { if (k < len) do { if (O[k] === search) return true; } while (++k < len); }
      else if (k < len) do { var e = O[k]; if (e !== e) return true; } while (++k < len);
      return false;
    },
    indexOf: function indexOf(search) {
      var O = toObj(this), len = lenOf(O);
      if (len === 0) return -1;
      var n = toInt(arguments[1]);
      if (n === Infinity) return -1;
      var k = n >= 0 ? n : len + n < 0 ? 0 : len + n;
      if (k < len) do { if (k in O && O[k] === search) return k; } while (++k < len);
      return -1;
    },
    lastIndexOf: function lastIndexOf(search) {
      var O = toObj(this), len = lenOf(O);
      if (len === 0) return -1;
      var n = arguments.length > 1 ? toInt(arguments[1]) : len - 1;
      if (n === -Infinity) return -1;
      var k = n >= 0 ? (n < len - 1 ? n : len - 1) : len + n;
      for (; k >= 0; k--) if (k in O && O[k] === search) return k;
      return -1;
    },
    join: function join(separator) {
      var O = toObj(this), len = lenOf(O), sep = separator === undefined ? ',' : toStr(separator), R = '';
      for (var k = 0; k < len; k++) {
        if (k > 0) R += sep;
        var e = O[k];
        if (e !== undefined && e !== null) R += toStr(e);
      }
      return R;
    },
    toLocaleString: function toLocaleString() {
      var O = toObj(this), len = lenOf(O), R = '';
      for (var k = 0; k < len; k++) {
        if (k > 0) R += ',';
        var e = O[k];
        if (e !== undefined && e !== null) R += toStr(rapply(callable(e.toLocaleString), e, []));
      }
      return R;
    },
    reverse: function reverse() {
      var O = toObj(this), len = lenOf(O), middle = mfloor(len / 2);
      for (var lower = 0; lower !== middle; lower++) {
        var upper = len - lower - 1, le = lower in O, lv, ue, uv;
        if (le) lv = O[lower];
        ue = upper in O;
        if (ue) uv = O[upper];
        if (le && ue) { O[lower] = uv; O[upper] = lv; }
        else if (ue) { O[lower] = uv; delete O[upper]; }
        else if (le) { delete O[lower]; O[upper] = lv; }
      }
      return O;
    },
    fill: function fill(value) {
      var O = toObj(this), len = lenOf(O), k = rel(arguments[1], len), fin = arguments[2] === undefined ? len : rel(arguments[2], len);
      for (; k < fin; k++) O[k] = value;
      return O;
    },
    copyWithin: function copyWithin(target, start) {
      var O = toObj(this), len = lenOf(O), to = rel(target, len), from = rel(start, len);
      var fin = arguments[2] === undefined ? len : rel(arguments[2], len);
      var count = fin - from < len - to ? fin - from : len - to, dir = 1;
      if (from < to && to < from + count) { dir = -1; from = from + count - 1; to = to + count - 1; }
      for (; count > 0; count--) {
        if (from in O) O[to] = O[from]; else delete O[to];
        from += dir; to += dir;
      }
      return O;
    },
    every: function every(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var k = 0;
      if (len > 0) do { if (k in O && !f(O[k], k, O)) return false; } while (++k < len);
      return true;
    },
    some: function some(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var k = 0;
      if (len > 0) do { if (k in O && f(O[k], k, O)) return true; } while (++k < len);
      return false;
    },
    forEach: function forEach(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var k = 0;
      if (len > 0) do { if (k in O) f(O[k], k, O); } while (++k < len);
    },
    map: function map(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var A = speciesCreate(O, len);
      var k = 0;
      if (len > 0) do { if (k in O) { D.value = f(O[k], k, O); defProp(A, k, D); } } while (++k < len);
      D.value = undefined;
      return A;
    },
    filter: function filter(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var A = speciesCreate(O, 0), to = 0;
      var k = 0;
      if (len > 0) do { if (k in O) { var v = O[k]; if (f(v, k, O)) { D.value = v; defProp(A, to++, D); } } } while (++k < len);
      D.value = undefined;
      return A;
    },
    find: function find(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      for (var k = 0; k < len; k++) { var v = O[k]; if (f(v, k, O)) return v; }
      return undefined;
    },
    findIndex: function findIndex(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      for (var k = 0; k < len; k++) if (f(O[k], k, O)) return k;
      return -1;
    },
    findLast: function findLast(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      for (var k = len - 1; k >= 0; k--) { var v = O[k]; if (f(v, k, O)) return v; }
      return undefined;
    },
    findLastIndex: function findLastIndex(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      for (var k = len - 1; k >= 0; k--) if (f(O[k], k, O)) return k;
      return -1;
    },
    reduce: function reduce(cb) {
      var O = toObj(this), len = lenOf(O), k = 0, acc;
      callable(cb);
      if (arguments.length > 1) acc = arguments[1];
      else {
        for (; k < len && !(k in O); k++) {}
        if (k >= len) throw new TypeErr('Reduce of empty array with no initial value');
        acc = O[k++];
      }
      for (; k < len; k++) if (k in O) acc = cb(acc, O[k], k, O);
      return acc;
    },
    reduceRight: function reduceRight(cb) {
      var O = toObj(this), len = lenOf(O), k = len - 1, acc;
      callable(cb);
      if (arguments.length > 1) acc = arguments[1];
      else {
        for (; k >= 0 && !(k in O); k--) {}
        if (k < 0) throw new TypeErr('Reduce of empty array with no initial value');
        acc = O[k--];
      }
      for (; k >= 0; k--) if (k in O) acc = cb(acc, O[k], k, O);
      return acc;
    },
    slice: function slice(start, end) {
      var O = toObj(this), len = lenOf(O), k = rel(start, len), fin = end === undefined ? len : rel(end, len);
      var A = speciesCreate(O, fin - k > 0 ? fin - k : 0), n = 0;
      for (; k < fin; k++, n++) if (k in O) put(A, n, O[k]);
      setLength(A, n);
      return A;
    },
    splice: function splice(start, deleteCount) {
      var O = toObj(this), len = lenOf(O), s = rel(start, len), items = arguments.length > 2 ? arguments.length - 2 : 0, dc, k, from, to;
      if (arguments.length === 0) dc = 0;
      else if (arguments.length === 1) dc = len - s;
      else { dc = toInt(deleteCount); dc = dc < 0 ? 0 : dc > len - s ? len - s : dc; }
      if (len + items - dc > MAX) throw new TypeErr('The array would be too long');
      var A = speciesCreate(O, dc);
      for (k = 0; k < dc; k++) { from = s + k; if (from in O) put(A, k, O[from]); }
      setLength(A, dc);
      if (items < dc) {
        for (k = s; k < len - dc; k++) { from = k + dc; to = k + items; if (from in O) O[to] = O[from]; else delete O[to]; }
        for (k = len; k > len - dc + items; k--) delete O[k - 1];
      } else if (items > dc) {
        for (k = len - dc; k > s; k--) { from = k + dc - 1; to = k + items - 1; if (from in O) O[to] = O[from]; else delete O[to]; }
      }
      for (k = 0; k < items; k++) O[s + k] = arguments[k + 2];
      setLength(O, len - dc + items);
      return A;
    },
    shift: function shift() {
      var O = toObj(this), len = lenOf(O);
      if (len === 0) { setLength(O, 0); return undefined; }
      var first = O[0];
      for (var k = 1; k < len; k++) { if (k in O) O[k - 1] = O[k]; else delete O[k - 1]; }
      delete O[len - 1];
      setLength(O, len - 1);
      return first;
    },
    unshift: function unshift() {
      var O = toObj(this), len = lenOf(O), n = arguments.length;
      if (n > 0) {
        if (len + n > MAX) throw new TypeErr('The array would be too long');
        for (var k = len; k > 0; k--) { var from = k - 1, to = k + n - 1; if (from in O) O[to] = O[from]; else delete O[to]; }
        for (var j = 0; j < n; j++) O[j] = arguments[j];
      }
      setLength(O, len + n);
      return len + n;
    },
    concat: function concat() {
      var O = toObj(this), A = speciesCreate(O, 0), n = 0;
      for (var i = -1; i < arguments.length; i++) {
        var E = i < 0 ? O : arguments[i], spread = false;
        if (E !== null && (typeof E === 'object' || typeof E === 'function')) {
          var s = E[symSpreadable];
          spread = s !== undefined ? !!s : isArr(E);
        }
        if (spread) {
          var len = lenOf(E);
          if (n + len > MAX) throw new TypeErr('The array would be too long');
          for (var k = 0; k < len; k++, n++) if (k in E) put(A, n, E[k]);
        } else {
          if (n >= MAX) throw new TypeErr('The array would be too long');
          put(A, n++, E);
        }
      }
      setLength(A, n);
      return A;
    },
    flat: function flat() {
      var O = toObj(this), len = lenOf(O), d = arguments[0] === undefined ? 1 : toInt(arguments[0]);
      if (d < 0) d = 0;
      var A = speciesCreate(O, 0);
      flatten(A, O, len, 0, d);
      return A;
    },
    flatMap: function flatMap(cb) {
      var O = toObj(this), len = lenOf(O);
      callable(cb);
      var A = speciesCreate(O, 0);
      flatten(A, O, len, 0, 1, cb, arguments[1]);
      return A;
    },
    toReversed: function toReversed() {
      var O = toObj(this), len = lenOf(O), A = arrayCreate(len);
      for (var k = 0; k < len; k++) put(A, k, O[len - k - 1]);
      return A;
    },
    toSpliced: function toSpliced(start, skipCount) {
      var O = toObj(this), len = lenOf(O), s = rel(start, len), items = arguments.length > 2 ? arguments.length - 2 : 0, skip;
      if (arguments.length === 0) skip = 0;
      else if (arguments.length === 1) skip = len - s;
      else { skip = toInt(skipCount); skip = skip < 0 ? 0 : skip > len - s ? len - s : skip; }
      var newLen = len + items - skip;
      if (newLen > MAX) throw new TypeErr('The array would be too long');
      var A = arrayCreate(newLen), i = 0, r = s + skip, k;
      for (; i < s; i++) put(A, i, O[i]);
      for (k = 0; k < items; k++) put(A, i++, arguments[k + 2]);
      for (; i < newLen; i++, r++) put(A, i, O[r]);
      return A;
    },
    with: function (index, value) {
      var O = toObj(this), len = lenOf(O), r = toInt(index), at = r >= 0 ? r : len + r;
      if (at >= len || at < 0) throw new RangeErr('Invalid index');
      var A = arrayCreate(len);
      for (var k = 0; k < len; k++) put(A, k, k === at ? value : O[k]);
      return A;
    },
  };
  defProp(m.with, 'name', { value: 'with' });
  for (var name in m) defProp(AP, name, { value: m[name], writable: true, enumerable: false, configurable: true });

  // String.raw reads raw.length and walks it in native code, so { raw: { length: 2 ** 53 - 1 } } never returned
  // (R1.1-4, round 3; D-25). Here, as for the walkers above: length read once, every step bytecode.
  function toObject(v) { if (v === null || v === undefined) throw new TypeErr('Cannot convert undefined or null to object'); return Obj(v); }
  // A method, as the built-in is: no prototype, and not a constructor (R1.F1-4 (2)).
  var raw = { raw(template) {
    var subs = arguments.length - 1, lits = toObject(toObject(template).raw), len = toLen(lits.length), R = '', i = 0;
    if (len <= 0) return R;
    for (;;) {
      R += toStr(lits[i]);
      if (i + 1 === len) return R;
      if (i < subs) R += toStr(arguments[i + 1]);
      i++;
    }
  } }.raw;
  defProp(Str, 'raw', { value: raw, writable: true, enumerable: false, configurable: true });
}`,Ee={fuelPerTick:h.fuelPerTick,fuelAtLoad:h.fuelAtLoad,memoryLimitBytes:h.memoryLimitBytes,maxStackBytes:h.maxStackBytes,logLinesPerMatch:h.logLinesPerMatch,logLineChars:h.logLineChars},qn={BaseObjects:!0,Date:!0,Eval:!0,StringNormalize:!0,RegExp:!0,JSON:!0,Proxy:!0,MapSet:!0,TypedArrays:!0,Promise:!1},ye="Your bot has no onTick function: write function onTick(view, api) { ... } at the top level of the source.",Ce="Async functions, await and Promise are not available to bots.",Yn=`Your bot has no onTick function it can call. ${Ce} Write function onTick(view, api) { ... } without async, at the top level of the source.`,Kn="TypeError: not a function",Xn="TypeError: The comparison function must be either a function or undefined",at=new RegExp("(?<![\\w$])async(?![\\w$])"),Zn=new RegExp("[\\w$.]"),ei=new RegExp("\\s");function st(e){if(e.indexOf("import")<0)return!1;const t=e.length,r=new Uint8Array(t+3);let n=-1,i=-1;for(let a=t-1;a>=0;a--){const s=e.charCodeAt(a+2);s===10||s===13||s===8232||s===8233?i=a+2:s===42&&e.charCodeAt(a+3)===47&&(n=a+2);const o=e.charCodeAt(a);if(o===40)r[a]=1;else if(o===47){const l=e.charCodeAt(a+1);l===42?r[a]=n<0?0:r[n+2]:l===47&&(r[a]=i<0?0:r[i+1])}else(o===32||o>=9&&o<=13||o>127&&ei.test(e[a]))&&(r[a]=r[a+1])}for(let a=e.indexOf("import");a>=0;a=e.indexOf("import",a+6))if(r[a+6]===1&&!(a>0&&Zn.test(e[a-1])))return!0;return!1}const ti="TypeError: toPrimitive",ri="import() is not available to bots.",q="bot.js",ot=262144,ni="The bot threw a string too long to show.",ii="The bot threw an error whose name or message is too long to show.",se=Symbol("long"),ai=65536,be=8,si=new RegExp("(?<![\\w$])(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|\\d[\\d_]*)n(?![\\w$])");function oi(e){const t=si.exec(e);if(!t)return null;let r=1;for(let n=0;n<t.index;n++)e.charCodeAt(n)===10&&r++;return r}function li(e,t,r){const n=Qn.filter(i=>i!=="random"&&i!=="log").map(i=>`${i}: function () { var c = objCreate(null), k = 0; c[k++] = ${JSON.stringify(i)}; for (var i = 0; i < arguments.length && i < 4; i++) c[k++] = arg(arguments[i]); c.n = k; out[nOut++] = c; }`).join(`,
      `);return`(function () {
  'use strict';
  var G = globalThis;
  var parse = JSON.parse, stringify = JSON.stringify, imul = Math.imul, AB = ArrayBuffer, Str = String;
  var rapply = Reflect.apply, sliceS = String.prototype.slice, indexS = String.prototype.indexOf, pInt = parseInt, defProp = Object.defineProperty;
  // What the bootstrap's functions call when a bot calls them is taken here, before the bot's code runs, so a bot that
  // replaces a global or a method of a prototype changes nothing they do (R3a.2-2, D-61). test/bootstrap-source.test.ts
  // reads the bootstrap and fails on a function of it that reads a global when it runs.
  var Obj = Object, ArrayC = Array, TypeErr = TypeError, RangeErr = RangeError, mmin = Math.min, mfloor = Math.floor, JSONO = JSON, OP = Object.prototype;
  var objCreate = Object.create, gd = Object.getOwnPropertyDescriptor, gopd = gd, getProto = Object.getPrototypeOf, setProto = Object.setPrototypeOf;
  var rOwnKeys = Reflect.ownKeys, rSet = Reflect.set, rDefine = Reflect.defineProperty, rDelete = Reflect.deleteProperty, rIsExt = Reflect.isExtensible, rPrevent = Reflect.preventExtensions, rconstruct = Reflect.construct, realIsArray = Array.isArray;
  var RealSet = Set, setAdd = Set.prototype.add, setHas = Set.prototype.has, RealWM = WeakMap, wmGet = WeakMap.prototype.get, wmSet = WeakMap.prototype.set;
  var RealDate = G.Date, dateUTC = RealDate.UTC, realParse = RealDate.parse;
  var codeAt = String.prototype.charCodeAt, timeOf = RealDate.prototype.valueOf, toUTC = RealDate.prototype.toUTCString, symPrim = Symbol.toPrimitive;
  function digit(s, i) { var c = rapply(codeAt, s, [i]); return c >= 48 && c <= 57; }
  /**
   * True when a time of day ends just before index end (spaces and a GMT or UTC allowed between): digits, colons and a dot,
   * holding a colon between digits, after a T, a space or the start. A sign and four digits after a date alone are
   * its year or a time, which the interpreter reads in the host's zone (R2.3-6), so they are not a zone.
   */
  function timeBefore(s, end) {
    var k = end - 1;
    while (k >= 0 && rapply(codeAt, s, [k]) === 32) k--;
    if (k >= 2) {
      var tz = rapply(sliceS, s, [k - 2, k + 1]);
      if (tz === 'GMT' || tz === 'UTC') { k -= 3; while (k >= 0 && rapply(codeAt, s, [k]) === 32) k--; }
    }
    var colon = false;
    for (; k >= 0; k--) {
      var c = rapply(codeAt, s, [k]);
      if (c === 58) { if (!digit(s, k - 1) || !digit(s, k + 1)) return false; colon = true; }
      else if (c !== 46 && !(c >= 48 && c <= 57)) break;
    }
    if (!colon) return false;
    if (k < 0) return true;
    var before = rapply(codeAt, s, [k]);
    return before === 84 || before === 116 || before === 32;
  }
  /** True when the text ends in a zone: Z, or +hh:mm, +hhmm, -hh:mm, -hhmm (read by hand, since a bot can replace RegExp's methods). */
  function zoned(s) {
    var n = s.length;
    if (n > 0 && rapply(codeAt, s, [n - 1]) === 90) return timeBefore(s, n - 1);
    for (var w = 4; w <= 5; w++) {
      var at = n - w - 1;
      if (at < 0) continue;
      var sign = rapply(codeAt, s, [at]);
      if (sign !== 43 && sign !== 45) continue;
      if (w === 4 && digit(s, at + 1) && digit(s, at + 2) && digit(s, at + 3) && digit(s, at + 4)) return timeBefore(s, at);
      if (w === 5 && digit(s, at + 1) && digit(s, at + 2) && rapply(codeAt, s, [at + 3]) === 58 && digit(s, at + 4) && digit(s, at + 5)) return timeBefore(s, at);
    }
    return false;
  }
  /** True for the language's date-only forms (YYYY, YYYY-MM, YYYY-MM-DD, and the six-digit years with a sign), which it reads as UTC. */
  function dateOnly(s) {
    var n = s.length, i = 0, c = rapply(codeAt, s, [0]), y = 4;
    if (c === 43 || c === 45) { i = 1; y = 6; }
    for (var k = 0; k < y; k++) if (!digit(s, i + k)) return false;
    i += y;
    for (var part = 0; part < 2; part++) {
      if (i === n) return true;
      if (rapply(codeAt, s, [i]) !== 45 || !digit(s, i + 1) || !digit(s, i + 2)) return false;
      i += 3;
    }
    return i === n;
  }
  /** The text Date itself gives (toString is toUTCString here) ends in " GMT". */
  function gmt(s) { var n = s.length; return n > 4 && rapply(sliceS, s, [n - 4]) === ' GMT'; }
  // A text with a zone, a date-only text (UTC by the language's rule) or Date's own text: the same in every host zone (D-4).
  // The native parser reads the whole text: by its length, before (Manager's re-check at a762aee, point 5).
  function safeParse(s) { s = toStr(s); if (!(zoned(s) || dateOnly(s) || gmt(s))) return NaN; chars(s.length); return realParse(s); }
  /** The language's ToPrimitive with no hint, done here so a text without a zone never reaches the real constructor. */
  function toPrimitive(v) {
    var p = v[symPrim];
    if (p !== undefined && p !== null) {
      var r = rapply(p, v, ['default']);
      if (r === null || (typeof r !== 'object' && typeof r !== 'function')) return r;
      throw new TypeErr('Cannot convert object to primitive value');
    }
    var names = ['valueOf', 'toString'];
    for (var i = 0; i < 2; i++) {
      var f = v[names[i]];
      if (typeof f === 'function') {
        var x = rapply(f, v, []);
        if (x === null || (typeof x !== 'object' && typeof x !== 'function')) return x;
      }
    }
    throw new TypeErr('Cannot convert object to primitive value');
  }
  function FrozenDate() {
    var a = arguments;
    if (!new.target) return rapply(toUTC, new RealDate(0), []);
    if (a.length === 0) return new RealDate(0);
    if (a.length === 1) {
      var v = a[0];
      if (v !== null && (typeof v === 'object' || typeof v === 'function')) {
        var t;
        try { t = rapply(timeOf, v, []); } catch (e) { t = undefined; }
        if (t !== undefined) return new RealDate(t);
        v = toPrimitive(v);
      }
      return typeof v === 'string' ? new RealDate(safeParse(v)) : new RealDate(v);
    }
    return new RealDate(rapply(dateUTC, null, a));
  }
  FrozenDate.prototype = RealDate.prototype;
  FrozenDate.now = function now() { return 0; };
  FrozenDate.UTC = dateUTC;
  FrozenDate.parse = safeParse;
  var DP = RealDate.prototype;
  Object.defineProperty(DP, 'constructor', { value: FrozenDate, writable: true, configurable: true });
  ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds'].forEach(function (k) {
    DP['get' + k] = DP['getUTC' + k];
    if (k !== 'Day') DP['set' + k] = DP['setUTC' + k];
  });
  // The legacy getYear and setYear read and write local time; they are not needed, so they go.
  delete DP.getYear;
  delete DP.setYear;
  DP.getTimezoneOffset = function getTimezoneOffset() { return 0; };
  ['toString', 'toDateString', 'toTimeString', 'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].forEach(function (k) { DP[k] = DP.toUTCString; });
  G.Date = FrozenDate;
  delete Math.random;
  ['WeakRef', 'FinalizationRegistry', 'BigInt', 'BigInt64Array', 'BigUint64Array'].forEach(function (k) { delete G[k]; });
  ['getBigInt64', 'getBigUint64', 'setBigInt64', 'setBigUint64'].forEach(function (k) { delete DataView.prototype[k]; });
  function noCode() { throw new TypeErr('Making code from a string is not available to bots'); }
  // Without the Promise intrinsic (D-24) an async function has no prototype, so no AsyncFunction constructor is reachable;
  // the bootstrap makes no async function, since one in a runtime without Promise is never freed (create-sandbox.ts).
  [function () {}, function* () {}].forEach(function (f) {
    Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: noCode, writable: false, configurable: false });
  });
  noCode.prototype = Function.prototype;
  G.Function = noCode;
  // eval is a function that throws the same words (AC-10, AC-91, R2.1-3), so rules.json's answer is what a bot meets.
  // It is not the realm's own eval, so a call of it is never a direct eval.
  // A method, as the built-in is: named eval, length 1, no prototype, not a constructor.
  var noEval = { eval(x) { throw new TypeErr('Making code from a string is not available to bots'); } }.eval;
  Object.defineProperty(G, 'eval', { value: noEval, writable: true, enumerable: false, configurable: true });

  function textCompare(a, b) { var x = toStr(a), y = toStr(b); return x < y ? -1 : x > y ? 1 : 0; }
  function numberCompare(a, b) { return a !== a ? (b !== b ? 0 : 1) : b !== b ? -1 : a < b ? -1 : a > b ? 1 : 0; }
  function mergeSort(list, cmp) {
    var n = list.length, tmp = new ArrayC(n);
    for (var width = 1; width < n; width *= 2) {
      for (var lo = 0; lo < n; lo += 2 * width) {
        var mid = mmin(lo + width, n), hi = mmin(lo + 2 * width, n), i = lo, j = mid, k = lo;
        while (i < mid && j < hi) { var c = +cmp(list[j], list[i]); tmp[k++] = c < 0 ? list[j++] : list[i++]; }
        while (i < mid) tmp[k++] = list[i++];
        while (j < hi) tmp[k++] = list[j++];
      }
      var t = list; list = tmp; tmp = t;
    }
    return list;
  }
  function checkCmp(cmp) { if (cmp !== undefined && typeof cmp !== 'function') throw new TypeErr('The comparison function must be either a function or undefined'); }
  function arraySort(cmp) {
    checkCmp(cmp);
    var o = toObject(this), len = o.length >>> 0, vals = [], undef = 0, holes = 0;
    for (var i = 0; i < len; i++) { if (!(i in o)) holes++; else if (o[i] === undefined) undef++; else vals[vals.length] = o[i]; }
    var sorted = mergeSort(vals, cmp || textCompare), w = 0;
    for (var s = 0; s < sorted.length; s++) o[w++] = sorted[s];
    for (var u = 0; u < undef; u++) o[w++] = undefined;
    for (var h = 0; h < holes; h++) delete o[w++];
    return o;
  }
  function typedSort(cmp) {
    checkCmp(cmp);
    var vals = rapply(apSlice, this, []), sorted = mergeSort(vals, cmp || numberCompare);
    for (var i = 0; i < sorted.length; i++) this[i] = sorted[i];
    return this;
  }
  var AP = Array.prototype, TP = getProto(Int8Array.prototype), apSlice, tpSlice;
  Object.defineProperty(AP, 'sort', { value: arraySort, writable: true, configurable: true });
  if (AP.toSorted) Object.defineProperty(AP, 'toSorted', { value: function toSorted(cmp) { checkCmp(cmp); return rapply(arraySort, rapply(apSlice, this, []), [cmp]); }, writable: true, configurable: true });
  Object.defineProperty(TP, 'sort', { value: typedSort, writable: true, configurable: true });
  if (TP.toSorted) Object.defineProperty(TP, 'toSorted', { value: function toSorted(cmp) { return rapply(typedSort, rapply(tpSlice, this, []), [cmp]); }, writable: true, configurable: true });

  // Array.prototype's walkers in JavaScript: each reads length once and every step uses fuel (bootstrap-arrays.ts, D-23).
  (${zn})(AP, rapply, defProp, isArr, ArrayC, Obj, Str, mfloor, Symbol.species, Symbol.isConcatSpreadable, TypeErr, RangeErr);
  apSlice = AP.slice;
  // A typed array's built-ins walk its internal length, which no bot code can change in the middle, except by growing a
  // resizable buffer from a valueOf. So each first spends fuel for the most it can walk: the internal length, or the
  // buffer's maximum, one step of an empty loop for every ${be} elements (D-16, D-23).
  var MAX_LENGTH = 9007199254740991;
  function spend(n) {
    if (!(n > 0)) return;
    if (n > MAX_LENGTH) n = MAX_LENGTH;
    for (var i = 0; i < n; i += ${be}) {}
  }
  var taLength = gd(TP, 'length').get, taBytes = gd(TP, 'byteLength').get, taBuffer = gd(TP, 'buffer').get;
  var abMax = gd(AB.prototype, 'maxByteLength'), sabMax = typeof SharedArrayBuffer === 'function' ? gd(SharedArrayBuffer.prototype, 'maxByteLength') : undefined;
  function mostOf(t) {
    var len = rapply(taLength, t, []), bytes = rapply(taBytes, t, []), buf = rapply(taBuffer, t, []), most = bytes;
    try { most = rapply(abMax.get, buf, []); } catch (e) {
      try { most = sabMax ? rapply(sabMax.get, buf, []) : bytes; } catch (x) { most = bytes; }
    }
    var per = len > 0 ? bytes / len : 1;
    var n = most / per;
    return n > len ? n : len;
  }
  ['copyWithin', 'every', 'fill', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'forEach', 'includes', 'indexOf', 'join', 'lastIndexOf',
   'map', 'reduce', 'reduceRight', 'reverse', 'set', 'slice', 'some', 'toLocaleString', 'toReversed', 'with'].forEach(function (k) {
    var f = TP[k];
    if (typeof f !== 'function') return;
    // slice and filter may make an array of another element type (a species), and set may copy from one: each element
    // is then converted, a cost per element (R3a.2-1), charged too unless set's source has this array's type.
    var convert = k === 'slice' || k === 'filter' ? 1 : k === 'set' ? 2 : 0;
    var w = { [k]: function () {
      var most = mostOf(this);
      spend(most);
      if (convert === 1 || (convert === 2 && !sameType(this, arguments[0]))) conversions(most);
      return rapply(f, this, arguments);
    } }[k];
    defProp(w, 'length', { value: f.length, configurable: true });
    defProp(TP, k, { value: w, writable: true, configurable: true });
  });
  tpSlice = TP.slice;
  var taTag = gd(TP, Symbol.toStringTag).get;
  // %TypedArray%.prototype[Symbol.toStringTag]'s getter answers undefined for anything but a typed array, without a
  // throw, so these brand checks build no backtrace on a bot's behalf (R3a.3-5 (1)).
  function sameType(t, src) { var a = rapply(taTag, src, []); return a !== undefined && a === rapply(taTag, t, []); }
  // CR-1, AC-89, D-49, D-53, D-61: a native built-in whose work the interrupt counter does not see is charged for it,
  // in steps of an empty loop (spend), from limits.json. The rules (D-61):
  // - every helper a wrapper calls was taken before the bot ran (the captures at the top);
  // - a charge is made before the native work where its size is known before, so a call too big for the fuel is
  //   stopped before it starts. Where only the native call can tell (how far a search went, where a match ended, the
  //   text of a getter the call reads), it is made right after the call, with no bot code between the work and the
  //   charge; and where a call can throw after its work, the throw charges the most the call could have done. So no
  //   throw a bot can catch skips a charge;
  // - each wrapper reads each argument once and hands the native method only what it charged for (R3a.1-2);
  // - where the engine itself would call an intrinsic that no wrapper sees (a species default, the built-in exec when
  //   exec is not callable, Array.prototype.toString's fallback), the method is written here in JavaScript from the
  //   language's steps, so that intrinsic is never reached that way.
  // test/m3-core.test.ts walks everything a bot can reach and fails on a native function on none of its lists
  // (R3a.1-1); test/bootstrap-source.test.ts lists every call of native code from the bootstrap, with its reason.
  var NF = ${JSON.stringify($t.nativeFuel)};
  var STR_MAX = 1073741823;
  // Each charge is one loop of so many steps (as spend's loop of a step for every ${be}), written out in each so a
  // small charge costs one call, not three.
  function charge(steps) { for (var i = 0; i < steps; i++) {} }
  function chars(n) { for (var i = 0, k = n / NF.charsPerStep; i < k; i++) {} }
  function heavy(n) { for (var i = 0, k = n / NF.jsonCharsPerStep; i < k; i++) {} }
  function items(n) { for (var i = 0, k = n * NF.stepsPerItem; i < k; i++) {} }
  function bytes(n) { for (var i = 0, k = n / NF.bytesPerStep; i < k; i++) {} }
  function conversions(n) { for (var i = 0, k = n / NF.conversionsPerStep; i < k; i++) {} }
  function search(textLen, needleLen) { for (var i = 0, k = textLen * (needleLen > 1 ? needleLen : 1) / NF.comparisonsPerStep; i < k; i++) {} }
  function toStr(v) { if (typeof v === 'symbol') throw new TypeErr('cannot convert symbol to string'); return Str(v); }
  function isObj(v) { return v !== null && (typeof v === 'object' || typeof v === 'function'); }
  /**
   * IsArray walks a chain of Proxies to its end in native code, without a trap (and Object.prototype.toString and JSON
   * with it): by the chain's length, which the Proxy constructor records, before (D-61). Every Proxy is made by it.
   */
  var proxyDepth;
  function chainOf(v) { var d = proxyDepth !== undefined && isObj(v) ? rapply(wmGet, proxyDepth, [v]) : undefined; return d === undefined ? 0 : d; }
  function isArr(v) { var d = chainOf(v); if (d > 0) items(d); return rapply(realIsArray, undefined, [v]); }
  function toObject(v) { if (v === null || v === undefined) throw new TypeErr('cannot convert undefined or null to object'); return Obj(v); }
  function coercible(t, k) { if (t === null || t === undefined) throw new TypeErr('String.prototype.' + k + ' called on null or undefined'); }
  function num(v) { return v === undefined ? v : +v; }
  /** ToIntegerOrInfinity of a number, by operators only: no function a bot could replace (R3a.2-2). */
  function toInt(n) { if (n !== n) return 0; if (n === Infinity || n === -Infinity) return n; var r = n - n % 1; return r === 0 ? 0 : r; }
  function toLength(v) { var n = toInt(+v); return n <= 0 ? 0 : n > MAX_LENGTH ? MAX_LENGTH : n; }
  /** A relative index (slice's start or end), clamped to [0, len]. */
  function rel(v, len) { var n = toInt(v); if (n < 0) { n = len + n; return n < 0 ? 0 : n; } return n < len ? n : len; }
  function clamp(v, len) { var n = toInt(v); return n < 0 ? 0 : n < len ? n : len; }
  /** ToIndex's number, unchecked: a negative or huge size is passed on, for the native method to refuse as it does. */
  function sizeOf(v) { return v === undefined ? 0 : toInt(+v); }
  /** Bytes the interpreter will try to allocate: a size it refuses at once (negative, or over its memory limit) costs nothing (R3a.1-4). */
  function alloc(n) { if (n >= 0 && n <= ${r.memoryLimitBytes}) bytes(n); }
  /** A data property defined, not set, as the language's CreateDataProperty: a setter a bot put on a prototype never sees it. */
  var DD = objCreate(null); DD.writable = true; DD.enumerable = true; DD.configurable = true;
  function dataProp(o, k, v) { DD.value = v; defProp(o, k, DD); DD.value = undefined; }
  /** A property that can be changed but is not listed or written, as a function's length and name: no prototype (R3a.3-4). */
  var CD = objCreate(null); CD.configurable = true;
  function fixedProp(o, k, v) { CD.value = v; defProp(o, k, CD); CD.value = undefined; }
  /** Text copied out of s from a to b, charged by its length before. */
  function part(s, a, b) { if (!(b > a)) return ''; chars(b - a); return rapply(sliceS, s, [a, b]); }
  var symSpecies = Symbol.species, speciesGetter = gd({ get x() { return this; } }, 'x').get, symMatch = Symbol.match, symMatchAll = Symbol.matchAll, symSearch = Symbol.search, symSplit = Symbol.split, symReplace = Symbol.replace, symIter = Symbol.iterator, symTag = Symbol.toStringTag;
  var RealRE = RegExp, REP = RealRE.prototype, reSource = gd(REP, 'source').get, reGlobal = gd(REP, 'global').get, reSticky = gd(REP, 'sticky').get, RealProxy = Proxy, proxyRevocable = Proxy.revocable;
  var reIgnoreCase = gd(REP, 'ignoreCase').get, reUnicode = gd(REP, 'unicode').get, reSetsD = gd(REP, 'unicodeSets'), reUnicodeSets = reSetsD === undefined ? undefined : reSetsD.get, realExecTop = REP.exec;
  var reIndicesD = gd(REP, 'hasIndices'), reHasIndices = reIndicesD === undefined ? undefined : reIndicesD.get;
  /**
   * Text the case maps, normalize and localeCompare do little work for: only ASCII (no decomposition, no mark to put
   * in order, no case map that grows), and only characters below U+0300 (no combining mark, so no run of marks to put
   * in order). Each answer is one scan of the bootstrap's own expressions, which no bot can reach, by the native exec,
   * charged as a text read (charsPerStep), before (D-66).
   */
  var NOT_ASCII = new RealRE('[^\\x00-\\x7f]'), NOT_LOW = new RealRE('[^\\x00-\\u02ff]');
  function asciiOnly(s) { chars(s.length); return rapply(realExecTop, NOT_ASCII, [s]) === null; }
  function lowOnly(s) { chars(s.length); return rapply(realExecTop, NOT_LOW, [s]) === null; }
  /** The size of a text's class (0 ASCII, 1 below U+0300, 2 the rest): what normalize and localeCompare cost by. */
  function textClass(s) { return asciiOnly(s) ? 0 : lowOnly(s) ? 1 : 2; }
  /** A RegExp's brand, checked in constant time: the global flag's getter throws for anything else. */
  function hasMatcher(v) { if (!isObj(v) || v === REP) return false; try { rapply(reGlobal, v, []); return true; } catch (e) { return false; } }
  function isRegExp(v) { if (!isObj(v)) return false; var m = v[symMatch]; if (m !== undefined) return !!m; return hasMatcher(v); }
  /** GetMethod: a property read once, on a primitive too. */
  function method(v, sym) { var f = v[sym]; if (f === undefined || f === null) return undefined; if (typeof f !== 'function') throw new TypeErr('not a function'); return f; }
  /** A list built in a fueled loop from an array-like, its length read once (CreateListFromArrayLike). */
  function listOf(a) { if (!isObj(a)) throw new TypeErr('not an object'); var n = toLength(a.length), out = []; for (var i = 0; i < n; i++) out[i] = a[i]; return out; }
  /** An iterable's values, stepped in JavaScript (IterableToList), the iterator's next read once. */
  function valuesOf(obj, fn) {
    var it = rapply(fn, obj, []);
    if (!isObj(it)) throw new TypeErr('not an object');
    var next = it.next, out = [];
    for (;;) { var r = rapply(next, it, []); if (!isObj(r)) throw new TypeErr('iterator must return an object'); if (r.done) return out; out[out.length] = r.value; }
  }
  // IsConstructor without reading C's prototype: a Proxy of C with a construct trap is a constructor when C is (R3a.2-3).
  var ctorProbe = objCreate(null);
  ctorProbe.construct = function () { return ctorProbe; };
  function isConstructor(C) { if (typeof C !== 'function') return false; try { rconstruct(new RealProxy(C, ctorProbe), []); return true; } catch (e) { return false; } }
  /** Puts a method on obj with the native method's length; a method, so it has no prototype and is not a constructor. */
  function put(obj, k, w, len) { defProp(w, 'length', { value: len, configurable: true }); defProp(obj, k, { value: w, writable: true, configurable: true }); }
  var SP = String.prototype, orig = {};
  ['repeat', 'padStart', 'padEnd', 'concat', 'slice', 'substring', 'substr', 'indexOf', 'lastIndexOf', 'includes', 'startsWith', 'endsWith', 'split', 'replace', 'replaceAll', 'match', 'matchAll', 'search', 'localeCompare', 'normalize', 'toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase', 'trim', 'trimStart', 'trimEnd', 'isWellFormed', 'toWellFormed', 'anchor', 'big', 'blink', 'bold', 'fixed', 'fontcolor', 'fontsize', 'italics', 'link', 'small', 'strike', 'sub', 'sup'].forEach(function (k) { orig[k] = SP[k]; });
  /** True when the flags text holds c: a search of the text, charged before (Manager's re-check at a762aee, point 1). */
  function hasFlag(f, c) { if (f.length > 16) search(f.length, 1); return rapply(indexS, f, [c]) >= 0; }
  /** The flags a matcher reads: 1 global, 2 unicode (u or v), 4 sticky; four searches of the text, charged when it is long. */
  function flagBits(f) {
    if (f.length > 16) search(f.length * 4, 1);
    return (rapply(indexS, f, ['g']) >= 0 ? 1 : 0) | (rapply(indexS, f, ['u']) >= 0 || rapply(indexS, f, ['v']) >= 0 ? 2 : 0) | (rapply(indexS, f, ['y']) >= 0 ? 4 : 0);
  }
  var S = {
    repeat(count) {
      coercible(this, 'repeat'); var s = toStr(this), n = toInt(+count);
      // Only a result the language will build is charged; a count it refuses is refused by it (R3a.1-4).
      if (n >= 0 && n < Infinity && s.length * n <= STR_MAX) chars(s.length * n);
      return rapply(orig.repeat, s, [n]);
    },
    padStart(maxLength, fill) { coercible(this, 'padStart'); return pad(this, 'padStart', maxLength, fill); },
    padEnd(maxLength, fill) { coercible(this, 'padEnd'); return pad(this, 'padEnd', maxLength, fill); },
    // The list is defined, not set, so an index setter on Array.prototype neither takes a text nor shows the native
    // method another (R3a.3-4).
    concat() { coercible(this, 'concat'); var s = toStr(this), args = [], n = s.length; for (var i = 0; i < arguments.length; i++) { var a = toStr(arguments[i]); dataProp(args, i, a); n += a.length; } chars(n); return rapply(orig.concat, s, args); },
    // The part copied is known from the numbers before the copy (D-61).
    slice(a, b) {
      coercible(this, 'slice'); var s = toStr(this), x = num(a), y = num(b), len = s.length;
      var from = x === undefined ? 0 : rel(x, len), to = y === undefined ? len : rel(y, len);
      if (to > from) chars(to - from);
      return rapply(orig.slice, s, [x, y]);
    },
    substring(a, b) {
      coercible(this, 'substring'); var s = toStr(this), x = num(a), y = num(b), len = s.length;
      var i = x === undefined ? 0 : clamp(x, len), j = y === undefined ? len : clamp(y, len);
      chars(i > j ? i - j : j - i);
      return rapply(orig.substring, s, [x, y]);
    },
    substr(a, b) {
      coercible(this, 'substr'); var s = toStr(this), x = num(a), y = num(b), len = s.length;
      var i = x === undefined ? 0 : rel(x, len), n = y === undefined ? len : clamp(y, len);
      chars(i + n > len ? len - i : n);
      return rapply(orig.substr, s, [x, y]);
    },
    indexOf(x, p) { coercible(this, 'indexOf'); var s = toStr(this), x2 = toStr(x); search(s.length, x2.length); return rapply(orig.indexOf, s, [x2, num(p)]); },
    lastIndexOf(x, p) { coercible(this, 'lastIndexOf'); var s = toStr(this), x2 = toStr(x); search(s.length, x2.length); return rapply(orig.lastIndexOf, s, [x2, num(p)]); },
    includes(x, p) { coercible(this, 'includes'); return find(this, 'includes', x, p, true); },
    startsWith(x, p) { coercible(this, 'startsWith'); return find(this, 'startsWith', x, p, false); },
    endsWith(x, p) { coercible(this, 'endsWith'); return find(this, 'endsWith', x, p, false); },
    split(sep, limit) {
      coercible(this, 'split');
      if (sep !== undefined && sep !== null) { var f = method(sep, symSplit); if (f) return rapply(f, sep, [this, limit]); }
      var s = toStr(this), lim = limit === undefined ? 4294967295 : limit >>> 0, R = toStr(sep);
      // The search, and the pieces, which copy the text: before. The list's length is known only after; no bot code
      // runs between the native split and its charge.
      if (sep !== undefined) search(s.length, R.length);
      chars(s.length);
      var r = rapply(orig.split, s, [sep === undefined ? undefined : R, lim]);
      items(r.length);
      return r;
    },
    replace(pat, rep) { coercible(this, 'replace'); return replacing(this, false, pat, rep); },
    replaceAll(pat, rep) {
      coercible(this, 'replaceAll');
      if (pat !== undefined && pat !== null && isRegExp(pat)) { var fl = pat.flags; coercible(fl, 'replaceAll'); if (!hasFlag(toStr(fl), 'g')) throw new TypeErr('regexp must have the global flag'); }
      return replacing(this, true, pat, rep);
    },
    match(re) { coercible(this, 'match'); return matching(this, re, symMatch, undefined); },
    matchAll(re) {
      coercible(this, 'matchAll');
      if (re !== undefined && re !== null && isRegExp(re)) { var fl = re.flags; coercible(fl, 'matchAll'); if (!hasFlag(toStr(fl), 'g')) throw new TypeErr('regexp must have the global flag'); }
      return matching(this, re, symMatchAll, 'g');
    },
    search(re) { coercible(this, 'search'); return matching(this, re, symSearch, undefined); },
    // localeCompare puts each text in its canonical form first: by each text's class, before (D-66).
    localeCompare(that) { coercible(this, 'localeCompare'); var s = toStr(this), t = toStr(that); compareCost(s); compareCost(t); return rapply(orig.localeCompare, s, [t]); },
    // The form is turned into text and read by the native method too (Manager's re-check at a762aee, point 2). The
    // text is charged by what the form can make of it and by the marks it may put in order, before (Manager's re-check
    // at 000c3c2: U+FDFA becomes 18 characters; D-66).
    normalize(form) {
      coercible(this, 'normalize'); var s = toStr(this), f = form === undefined ? undefined : toStr(form);
      chars(f === undefined ? 0 : f.length);
      var k = f === undefined || f === 'NFC' ? 'nfc' : f === 'NFD' ? 'nfd' : f === 'NFKC' ? 'nfkc' : f === 'NFKD' ? 'nfkd' : '';
      if (k !== '') normalizeCost(s, k);
      return rapply(orig.normalize, s, [f]);
    },
  };
  /**
   * D-66, measured on the engine (limits.json nativeFuel.text, steps of the charge's loop): normalize is linear in its
   * text at a rate set by the form and the text's class, and puts each run of combining marks in order in the run's
   * length squared (8,000 marks took 55 ms); localeCompare does the same to both texts.
   */
  function normalizeCost(s, k) {
    var n = s.length, c = textClass(s), T = NF.text;
    if (c === 0) charge(n * T.normalizeAscii[k]);
    else if (c === 1) charge(n * T.normalizeLow[k]);
    else { charge(n * T.normalizeOther[k]); charge(n * n / T.marksOrderedPerStep); }
  }
  function compareCost(s) {
    var n = s.length, c = textClass(s), T = NF.text;
    if (c === 0) charge(n * T.compareAscii);
    else if (c === 1) charge(n * T.compareLow);
    else { charge(n * T.compareOther); charge(n * n / T.compareMarksPerStep); }
  }
  function pad(t, k, maxLength, fill) {
    var s = toStr(t), n = toLength(maxLength);
    if (n <= s.length) return s;
    var f = fill === undefined ? ' ' : toStr(fill);
    // Padding that is never built (an empty filler) is not charged (R3a.1-4).
    if (f !== '' && n <= STR_MAX) chars(n - s.length);
    return rapply(orig[k], s, [n, f]);
  }
  function find(t, k, x, p, whole) {
    var s = toStr(t);
    if (isRegExp(x)) throw new TypeErr('regexp not supported');
    var x2 = toStr(x);
    if (whole) search(s.length, x2.length); else chars(x2.length);
    return rapply(orig[k], s, [x2, num(p)]);
  }
  /** StringIndexOf: -1 past the end, as the language says (the native indexOf clamps its start). */
  function occurrence(s, p, from) { return from > s.length ? -1 : rapply(indexS, s, [p, from]); }
  var NO_CAPTURES = [];
  /**
   * replace and replaceAll with a text pattern, from the language's steps (D-61): every occurrence first, found by the
   * native search and charged before for the whole text; then each replacement, the bot's function a fueled call
   * whose text is charged as soon as it returns, and each piece of the result charged before it is copied. So a throw
   * from the function skips no charge (R3a.2-1).
   */
  function replacing(t, all, pat, rep) {
    if (pat !== undefined && pat !== null) { var f = method(pat, symReplace); if (f) return rapply(f, pat, [t, rep]); }
    if (typeof t === 'string' && typeof pat === 'string' && typeof rep === 'string' && plainTextReplace() && noDollar(rep)) return nativeReplace(t, all, pat, rep);
    var s = toStr(t), p = toStr(pat), fn = typeof rep === 'function', tpl = fn ? '' : toStr(rep);
    search(s.length, p.length);
    var at = objCreate(null), n = 0, adv = p.length > 0 ? p.length : 1;
    for (var i = occurrence(s, p, 0); i >= 0; i = all ? occurrence(s, p, i + adv) : -1) at[n++] = i;
    if (n === 0) return s;
    var out = '', end = 0;
    for (var j = 0; j < n; j++) {
      var pos = at[j], r = fn ? toStr(rapply(rep, undefined, [p, pos, s])) : substitute(p, s, pos, NO_CAPTURES, undefined, tpl);
      out = out + part(s, end, pos);
      chars(r.length);
      out = out + r;
      end = pos + p.length;
    }
    return out + part(s, end, s.length);
  }
  /**
   * CR-15, AC-100: replace and replaceAll natively, when the receiver, the pattern and the replacement are texts and the
   * replacement holds no "$" (D-75). The native method looks up the pattern's Symbol.replace again, through
   * String.prototype and Object.prototype: plainTextReplace, read just before with no bot code between, holds that
   * neither has one of its own and that String.prototype's prototype is Object.prototype, whose own prototype cannot
   * change, so the lookup finds nothing and runs no bot code (D-61, rule 3). Charged before by the search (the text's
   * length times the pattern's, AC-89) and by the most the result can grow, so the native call never builds more
   * than was charged; after, by the text it made.
   */
  var realReplace = SP.replace, realReplaceAll = SP.replaceAll;
  function plainTextReplace() {
    return getProto(SP) === OP && gd(SP, symReplace) === undefined && gd(OP, symReplace) === undefined;
  }
  /** The replacement read for a "$", charged by its length before; with one it takes the language's steps. */
  function noDollar(r) { chars(r.length); return rapply(indexS, r, ['$']) < 0; }
  function nativeReplace(s, all, p, r) {
    var growth = r.length - p.length;
    search(s.length, p.length);
    if (growth > 0) chars((all ? (p.length === 0 ? s.length + 1 : s.length / p.length) : 1) * growth);
    var out = rapply(all ? realReplaceAll : realReplace, s, [p, r]);
    chars(out.length);
    // Each match that shortens the text does work the text made does not show: the matches, counted from the lengths
    // (each takes p.length - r.length away), no bot code between (R3b.1-2, D-77).
    if (growth < 0) chars((s.length - out.length) / -growth * NF.charsPerRemovedMatch);
    return out;
  }
  /** GetSubstitution: a replacement template read in JavaScript, each piece charged before it is copied (D-61). */
  function substitute(matched, str, position, captures, named, tpl) {
    var m = tpl.length, out = '', i = 0;
    search(m, 1);
    for (;;) {
      var d = i < m ? rapply(indexS, tpl, ['$', i]) : -1;
      if (d < 0) return out + part(tpl, i, m);
      out = out + part(tpl, i, d);
      var c = d + 1 < m ? rapply(codeAt, tpl, [d + 1]) : 0, ref = 1, rep = '$';
      if (c === 36) ref = 2;
      else if (c === 96) { ref = 2; rep = part(str, 0, position); }
      else if (c === 38) { ref = 2; rep = matched; }
      else if (c === 39) { ref = 2; var tail = position + matched.length; rep = tail < str.length ? part(str, tail, str.length) : ''; }
      else if (c >= 48 && c <= 57) {
        var c2 = d + 2 < m ? rapply(codeAt, tpl, [d + 2]) : 0, two = c2 >= 48 && c2 <= 57, idx = two ? (c - 48) * 10 + c2 - 48 : c - 48, count = captures.length;
        if (two && idx > count) { two = false; idx = c - 48; }
        ref = two ? 3 : 2;
        if (idx >= 1 && idx <= count) { var cap = captures[idx - 1]; rep = cap === undefined ? '' : cap; }
        else rep = part(tpl, d, d + ref);
      } else if (c === 60) {
        ref = 2; rep = '$<';
        if (named !== undefined) {
          // Each "$<" searches the rest of the template for its ">": charged each time, as it is done each time.
          search(m - d, 1);
          var gt = rapply(indexS, tpl, ['>', d + 2]);
          if (gt >= 0) { ref = gt + 1 - d; var got = named[part(tpl, d + 2, gt)]; rep = got === undefined ? '' : toStr(got); }
        }
      }
      chars(rep.length);
      out = out + rep;
      i = d + ref;
    }
  }
  function matching(t, re, sym, flags) {
    if (re !== undefined && re !== null) { var f = method(re, sym); if (f) return rapply(f, re, [t]); }
    var s = toStr(t), p = re === undefined ? '' : toStr(re);
    // A string pattern is compiled, as new RegExp would be: charged by its length (R3a.1-1) and by what it builds (D-66).
    heavy(p.length);
    charge(compileCost(p, flags));
    chars(s.length);
    var rx = flags === undefined ? rconstruct(RealRE, [p]) : rconstruct(RealRE, [p, flags]);
    return rx[sym](s);
  }
  // The text read once: the case methods, trim, the well-formed pair and Annex B's HTML methods.
  ['trim', 'trimStart', 'trimEnd', 'isWellFormed', 'toWellFormed', 'big', 'blink', 'bold', 'fixed', 'italics', 'small', 'strike', 'sub', 'sup'].forEach(function (k) {
    S[k] = { [k]() { coercible(this, k); var s = toStr(this); chars(s.length); return rapply(orig[k], s, []); } }[k];
  });
  // The case maps, by the text's class, before (D-66): ASCII as before; below U+0300 at the rate of the map that grows
  // most (U+00DF becomes SS); above, at the rate of the costliest (a final sigma looks around each one).
  ['toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase'].forEach(function (k) {
    S[k] = { [k]() {
      coercible(this, k); var s = toStr(this), c = textClass(s);
      if (c === 0) chars(s.length); else charge(s.length * (c === 1 ? NF.text.caseMapLow : NF.text.caseMapOther));
      return rapply(orig[k], s, []);
    } }[k];
  });
  ['anchor', 'fontcolor', 'fontsize', 'link'].forEach(function (k) {
    S[k] = { [k](v) { coercible(this, k); var s = toStr(this), a = toStr(v); chars(s.length + a.length); return rapply(orig[k], s, [a]); } }[k];
  });
  for (var sk in S) put(SP, sk, S[sk], orig[sk].length);
  // QuickJS's own aliases are the same functions again, as the language says (R3a.1-1).
  defProp(SP, 'trimLeft', { value: S.trimStart, writable: true, configurable: true });
  defProp(SP, 'trimRight', { value: S.trimEnd, writable: true, configurable: true });
  ['fromCharCode', 'fromCodePoint'].forEach(function (k) {
    var f = Str[k];
    put(Str, k, { [k]() { items(arguments.length); return rapply(f, Str, arguments); } }[k], f.length);
  });
  // The URI and escape functions: by the text's length, before (Manager's AC-89 list).
  ['escape', 'unescape', 'encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent'].forEach(function (k) {
    var f = G[k];
    put(G, k, { [k](v) { var s = toStr(v); heavy(s.length); return rapply(f, undefined, [s]); } }[k], f.length);
    defProp(G, k, { enumerable: false });
  });
  // RegExp: a pattern and its flags are compiled natively, by their length: the constructor and compile charge both
  // (R3a.1-1; Manager's re-check at a762aee, point 3). A RegExp given as the pattern keeps its own source, which is
  // what is charged; the native constructor reads its Symbol.match again, which cannot change what it compiles (D-53).
  /**
   * What a compile builds beyond its text (Manager's re-check at 000c3c2; D-66): a property escape loads a Unicode
   * table, and case-folds it under i; a property of strings (v) builds every string of the set; a range in a class
   * is case-folded under i, the more the wider it is; strings in a v-mode class are case-folded under i. Each is
   * charged at the worst measured for its kind (limits.json nativeFuel.compile), before the native compile; the
   * pattern's own text is charged by its length, as before. Read from the text in one fueled pass, so it needs no
   * reading the native compiler does.
   */
  var STRING_PROPS = objCreate(null);
  ['Basic_Emoji', 'Emoji_Keycap_Sequence', 'RGI_Emoji_Modifier_Sequence', 'RGI_Emoji_Flag_Sequence', 'RGI_Emoji_Tag_Sequence', 'RGI_Emoji_ZWJ_Sequence', 'RGI_Emoji'].forEach(function (k) { STRING_PROPS[k] = true; });
  /** The flags a compile reads, as a text: i, u and v from the native getters (no bot code runs). */
  function flagsOf(R) { return (rapply(reIgnoreCase, R, []) ? 'i' : '') + (rapply(reUnicode, R, []) ? 'u' : '') + (reUnicodeSets !== undefined && rapply(reUnicodeSets, R, []) ? 'v' : ''); }
  /** True when the pattern turns i on for a part of it, (?i:...) or (?mi-s:...): read as if for all of it. */
  function modifierI(P) {
    for (var at = rapply(indexS, P, ['(?', 0]); at >= 0; at = rapply(indexS, P, ['(?', at + 2])) {
      for (var j = at + 2; j < P.length; j++) {
        var c = rapply(codeAt, P, [j]);
        if (c === 105) return true;
        if (!(c === 45 || (c >= 97 && c <= 122))) break;
      }
    }
    return false;
  }
  /** How many properties of strings a v pattern holds: each is tried string by string at every place (RM3a.R3-1). */
  function stringProps(P, v) {
    if (!v) return 0;
    var n = P.length, count = 0;
    for (var i = 0; i < n - 2; i++) {
      if (rapply(codeAt, P, [i]) !== 92) continue;
      var d = rapply(codeAt, P, [i + 1]);
      if ((d === 112 || d === 80) && rapply(codeAt, P, [i + 2]) === 123) {
        var close = rapply(indexS, P, ['}', i + 3]);
        if (close < 0) close = n;
        if (STRING_PROPS[rapply(sliceS, P, [i + 3, close])] === true) count++;
        i = close;
      } else i++;
    }
    return count;
  }
  function compileCost(P, F) {
    var f = F === undefined ? '' : F, v = hasFlag(f, 'v'), uni = v || hasFlag(f, 'u'), ci = hasFlag(f, 'i') || modifierI(P), C = NF.compile;
    var n = P.length, cost = 0, depth = 0, first = -1;
    for (var i = 0; i < n; i++) {
      var c = rapply(codeAt, P, [i]);
      if (c === 92) {
        var d = i + 1 < n ? rapply(codeAt, P, [i + 1]) : 0;
        if ((d === 112 || d === 80) && uni && i + 2 < n && rapply(codeAt, P, [i + 2]) === 123) {
          var close = rapply(indexS, P, ['}', i + 3]);
          if (close < 0) close = n;
          cost += v && STRING_PROPS[rapply(sliceS, P, [i + 3, close])] === true ? C.stringProperty : ci ? C.propertyCaseless : C.property;
          i = close;
          continue;
        }
        if (d === 113 && v && depth > 0 && ci) cost += C.stringsCaseless;
        i++;
        continue;
      }
      if (c === 91 && (depth === 0 || v)) { depth++; first = i + 1; if (i + 1 < n && rapply(codeAt, P, [i + 1]) === 94) first = i + 2; continue; }
      if (c === 93 && depth > 0) { depth--; continue; }
      if (c === 45 && depth > 0 && ci && i > first && i + 1 < n) {
        var e = rapply(codeAt, P, [i + 1]);
        // v's set difference "--" is no range; its operands are charged for themselves.
        if (v && (e === 45 || rapply(codeAt, P, [i - 1]) === 45)) continue;
        if (e === 93) continue;
        var a = rapply(codeAt, P, [i - 1]), escA = i - 2 >= 0 && rapply(codeAt, P, [i - 2]) === 92;
        // A range between two plain characters of the same plane, at most 256 wide, folds a few cases; any other range
        // (an escape at either end, a surrogate) is charged as the widest.
        var narrow = !escA && e !== 92 && e !== 91 && a < 55296 && e < 55296 && e >= a && e - a <= 256;
        cost += narrow ? C.range : C.wideRange;
      }
    }
    return cost;
  }
  function RegExpW(pattern, flags) {
    var re = isRegExp(pattern);
    if (new.target === undefined && re && flags === undefined && pattern.constructor === RegExpW) return pattern;
    var P, F = flags;
    if (hasMatcher(pattern)) { P = pattern; var src = rapply(reSource, pattern, []); heavy(src.length); if (F !== undefined) { F = toStr(F); chars(F.length); } charge(compileCost(src, F === undefined ? flagsOf(pattern) : F)); }
    else {
      if (re) { P = pattern.source; if (F === undefined) F = pattern.flags; P = P === undefined ? '' : toStr(P); heavy(P.length); }
      else { P = pattern === undefined ? '' : toStr(pattern); heavy(P.length); }
      if (F !== undefined) { F = toStr(F); chars(F.length); }
      charge(compileCost(P, F));
    }
    return rconstruct(RealRE, F === undefined ? [P] : [P, F], new.target === undefined || new.target === RegExpW ? RealRE : new.target);
  }
  defProp(RegExpW, 'name', { value: 'RegExp', configurable: true });
  defProp(RegExpW, 'prototype', { value: REP, writable: false, enumerable: false, configurable: false });
  defProp(REP, 'constructor', { value: RegExpW, writable: true, configurable: true });
  defProp(RegExpW, symSpecies, { get: speciesGetter, configurable: true });
  var realEscape = RealRE.escape;
  if (typeof realEscape === 'function') put(RegExpW, 'escape', { escape(s) { if (typeof s === 'string') chars(s.length); return rapply(realEscape, RealRE, [s]); } }.escape, 1);
  var realCompile = REP.compile;
  if (typeof realCompile === 'function') put(REP, 'compile', { compile(pattern, flags) {
    var P = pattern, F = flags;
    if (hasMatcher(pattern)) { var src = rapply(reSource, pattern, []); heavy(src.length); charge(compileCost(src, flagsOf(pattern))); }
    else { P = pattern === undefined ? '' : toStr(pattern); heavy(P.length); if (F !== undefined) { F = toStr(F); chars(F.length); } charge(compileCost(P, F)); }
    // A RegExp whose lastIndex cannot be written: the language compiles the new program and then throws, as it cannot
    // set lastIndex to 0. Here it throws the same TypeError before the program changes, so no compile can change a
    // program between an exec's charge and the native exec, which may call a lastIndex's valueOf (R3a.F1-2). The old
    // program is kept, which only a bot that catches the error and uses the RegExp again can see (D-63).
    // The language reads the pattern and flags first: a bad pattern or bad flags throw their own SyntaxError before
    // that TypeError (R3a.F2-4). So the pattern is built first with the captured RegExp, its compile charged above.
    if (hasMatcher(this)) {
      var lid = gd(this, 'lastIndex');
      if (lid !== undefined && lid.writable === false) {
        if (!hasMatcher(pattern)) rconstruct(RealRE, F === undefined ? [P] : [P, F], RealRE);
        throw new TypeErr('lastIndex is read-only');
      }
    }
    // The source may change: the backreference test is read again, and an exec running around this call sees it
    // (R3a.3-2: a compile from lastIndex's valueOf).
    if (isObj(this)) { rapply(wmDelete, sources, [this]); rapply(wmDelete, twins, [this]); lastR = undefined; }
    compiles++;
    return rapply(realCompile, this, F === undefined ? [P] : [P, F]);
  } }.compile, 2);
  // The source is escaped anew on every read: by its length, after (no bot code runs between).
  defProp(REP, 'source', { get: gd({ get source() { var r = rapply(reSource, this, []); chars(r.length); return r; } }, 'source').get, enumerable: false, configurable: true });
  /**
   * RegExpBuiltinExec, charged (D-61, D-66):
   * - lastIndex is read here and, when it is not a number, turned into one by ToLength here (a valueOf runs once, as
   *   the language runs it) and written back as that number, so the native exec reads a number and runs no bot code.
   *   Only then are the flags and the source read and the charge made, so a compile from that valueOf is charged
   *   (R3a.3-2). For a RegExp that is neither global nor sticky the language does not write lastIndex, so the value
   *   is put back after the call. When lastIndex cannot be written, the native exec calls the valueOf again; a counter
   *   of compiles, read before and after the call, then charges the source compiled by then, after the call;
   * - before the call, by the places it may try times the characters it may compare at each: the source's length,
   *   which bounds the atoms one try compares between two of the engine's polls (R3a.3-1). A sticky exec tries one
   *   place. A backreference compares the captured text again at each place: in a pattern the reading fully
   *   understands, a group of bounded width w as a needle of w times its exact repeats; any other as the rest of the
   *   text squared (AC-99 (b), D-72);
   * - after the call, by the characters scanned and copied into captures; a throw charges the most it could scan.
   */
  var realExec = REP.exec, wmDelete = RealWM.prototype['delete'], sources = new RealWM(), compiles = 0;
  var lastR, lastInfo;
  /** A RegExp's source length and backreference width (0: none), read once for each RegExp, charged by its length. */
  function sourceInfo(R) {
    if (R === lastR) return lastInfo;
    var b = rapply(wmGet, sources, [R]);
    if (b !== undefined) return b;
    var c0 = compiles, src = rapply(reSource, R, []), n = src.length;
    chars(n);
    var rw = refWidth(src, rapply(reUnicode, R, []), reUnicodeSets !== undefined && rapply(reUnicodeSets, R, []));
    var ng = namedGroups(src);
    b = { n: n, w: rw.w, k: rw.k, lb: rw.lb === true, sp: stringProps(src, reUnicodeSets !== undefined && rapply(reUnicodeSets, R, [])), ng: ng, g: captureGroups(src, ng), d: reHasIndices !== undefined && rapply(reHasIndices, R, []) === true };
    // R3b.F4-1 (D-151): should anything in the reading have compiled the RegExp, the reading is of a pattern it no
    // longer holds: none is stored, and it is read again (each reading charged by its length).
    if (compiles !== c0) return sourceInfo(R);
    rapply(wmSet, sources, [R, b]);
    lastR = R; lastInfo = b;
    return b;
  }
  /**
   * What the backreferences compare at one place (AC-99 (b), R3a.F1-1, D-72): w, the sum over every backreference
   * of the widest its group can hold times the times it is repeated by an exact quantifier ({n}) on it or on a group
   * around it, and k, the sum of those repeats, so a place compares at most the smaller of w and k times the rest of
   * the text. 0 with no backreference. This width bound is kept only for a pattern the reading fully understands
   * (D-72, the owner's option 1); every other pattern with a backreference is charged as unbounded, the rest of the
   * text squared, as at 000c3c2. Unbounded:
   * - any pattern with the v flag (D-88, the owner's option 2): its classes and properties of strings are choices the
   *   engine backs into, and the reading only partly reads that syntax (R3a.F3-1);
   * - the reading is not sure: a syntax it does not know, or a count of the backslashes before a digit or a k that
   *   differs from the opening scan's (an escape read with another length than the engine reads it);
   * - a backreference after a choice the engine can back into (a "|", or a quantifier other than {n}), anywhere
   *   before it in the source: each way back reaches it again (R3a.F2-1, Manager's F23);
   * - a backreference under a quantifier other than {n} (R3a.F2-3), or under {n} with a choice inside the atom;
   * - a backreference in a lookbehind, which compares the text before the place (R3a.F2-2);
   * - a referenced group with no bound, or under a quantifier.
   * One fueled pass over the source.
   */
  /**
   * How many named groups a pattern may have (R3b.2-1, D-84; R3b.3-2, D-89): each text "(?<" not followed by "=" or "!"
   * (a lookbehind). Read from the text alone, so an escaped parenthesis or one in a class counts too: it only charges
   * more, never less. The engine builds a groups object at each match of such a pattern, work no other native-path
   * charge sees; groupsObjects charges it.
   */
  function namedGroups(src) {
    var n = 0;
    for (var at = rapply(indexS, src, ['(?<', 0]); at >= 0; at = rapply(indexS, src, ['(?<', at + 3])) {
      var c = at + 3 < src.length ? rapply(codeAt, src, [at + 3]) : 0;
      if (c !== 61 && c !== 33) n++;
    }
    return n;
  }
  /** The groups objects of "matches" matches of a pattern with "ng" named groups (R3b.3-2, D-89). */
  function groupsObjects(matches, ng) { chars(matches * (NF.charsPerGroupsObject + ng * NF.charsPerNamedGroup)); }
  /**
   * How many capture groups a pattern may have (R3b.F1-1, D-93): each "(" not followed by "?", and each named group.
   * Read from the text alone, so an escaped parenthesis or one in a class counts too: it only charges more, never
   * less. At most 255, the most this engine compiles ("too many captures"), so the bound still holds.
   */
  function captureGroups(src, ng) {
    var n = ng;
    for (var at = rapply(indexS, src, ['(', 0]); at >= 0 && n < 255; at = rapply(indexS, src, ['(', at + 1])) {
      if (at + 1 >= src.length || rapply(codeAt, src, [at + 1]) !== 63) n++;
    }
    return n < 255 ? n : 255;
  }
  /**
   * The capture groups of a pattern that its charge at each place does not already price, on a text of "len"
   * (R3b.F1-1, D-93). chargeTries charges each place by the pattern's length, at most the text's: a group takes at
   * least two characters of the source ("()"), so that charge prices one group for every two characters it counts. Only
   * groups beyond it (many groups on a text shorter than the pattern) are charged again at each match.
   */
  function unpricedGroups(info, len) { var m = info.n < len ? info.n : len, u = info.g - (m >> 1); return u > 0 ? u : 0; }
  /**
   * What the engine builds at each of "execs" successful execs of a native match, split or replace on a text of "len",
   * beyond the matched text (R3b.F1-1, D-93): an entry for each capture group the place's charge does not price, and
   * with the d flag the indices array and a [start, end] pair for the match and each group; and for a named group
   * the groups object, and with d indices.groups beside it (R3b.3-2, D-89). Known exactly once the call returns, so
   * charged after it with no bot code between, or before it from a count.
   */
  function execArrays(info, execs, len) {
    if (execs <= 0) return;
    var u = unpricedGroups(info, len);
    if (u > 0 || info.d) chars(execs * (u * NF.charsPerCapture + (info.d ? NF.charsPerIndices + (info.g + 1) * NF.charsPerIndexPair : 0)));
    if (info.ng > 0) groupsObjects(info.d ? 2 * execs : execs, info.ng);
  }
  /**
   * With a named group, the engine searches the template from each "$<" for its ">" at every match (D-84: an unclosed
   * "$<" searches to the end). The characters one match's searches read, found in one pass: every "$<" before the
   * next ">" shares that search's end (R3b.3-2, D-89). Charged by the template's length.
   */
  function namedRefReach(r) {
    chars(r.length);
    var reach = 0, close = -1, n = r.length;
    for (var i = rapply(indexS, r, ['$', 0]); i >= 0; i = rapply(indexS, r, ['$', i + (rapply(codeAt, r, [i + 1]) === 36 ? 2 : 1)])) {
      if (rapply(codeAt, r, [i + 1]) !== 60) continue;
      if (close < i && close !== n) { close = rapply(indexS, r, ['>', i + 2]); if (close < 0) close = n; }
      reach += close - i;
    }
    return reach;
  }
  /**
   * The "$" in a replacement template, each counted (R3b.2-1, D-84): the engine reads each reference at every match,
   * and one that expands to nothing (a group that did not take part) adds nothing to the text made. Read before the
   * native call; the template is a primitive text, so no bot code runs.
   */
  function dollars(r) {
    chars(r.length);
    var n = 0;
    // "$$" is one reference, a "$" of the text made.
    for (var i = rapply(indexS, r, ['$', 0]); i >= 0; i = rapply(indexS, r, ['$', i + (rapply(codeAt, r, [i + 1]) === 36 ? 2 : 1)])) n++;
    return n;
  }
  // Each with its own lb (R3b.F4-1, D-151): a field a record lacks would be read from the bot's Object.prototype.
  var NO_REFS = { w: 0, k: 0, lb: false }, UNBOUNDED = { w: Infinity, k: 1, lb: false }, BEHIND = { w: Infinity, k: 1, lb: true };
  function refWidth(src, uni, v) {
    var n = src.length, seen = 0;
    for (var k = 0; k < n - 1; k++) if (rapply(codeAt, src, [k]) === 92) { var c = rapply(codeAt, src, [++k]); if ((c >= 49 && c <= 57) || c === 107) seen++; }
    if (seen === 0) return NO_REFS;
    // A lookbehind anywhere, with a backreference anywhere: the backreference may compare the text before the place,
    // so the whole text bounds it, not the rest (R3a.F2-2, D-74). Read from the text itself, whatever the reading makes
    // of the rest. Before the v flag's rule below, since the whole text squared is the larger charge.
    if (rapply(indexS, src, ['(?<=']) >= 0 || rapply(indexS, src, ['(?<!']) >= 0) return BEHIND;
    // The owner's option 2 (inbox 2026-12-05-bot-ladder-m3a-fix3, D-88): with the v flag the reading only partly reads
    // the syntax (classes of strings, properties of strings, nested classes, set operations), so a backreference there
    // is never bounded by the width: the rest of the text squared, as at 000c3c2 (R3a.F3-1).
    if (v) return UNBOUNDED;
    // The reading's notes are records with no prototype and a counter beside them (TR3a-3, D-96): an index set on a plain
    // array goes up to Array.prototype first, where a bot's accessor would take a backreference out of the charge.
    var st = { s: src, i: 0, n: n, uni: uni, count: 0, width: objCreate(null), quant: objCreate(null), names: objCreate(null), uses: objCreate(null), nu: 0, muls: objCreate(null), bad: false, seen: 0, choices: 0, behind: 0, unsure: false, exact: true, quantified: false };
    alternatives(st, 0);
    if (st.bad || st.unsure || st.i !== n || st.seen !== seen) return UNBOUNDED;
    var total = 0, repeats = 0;
    for (var q = 0; q < st.nu; q++) {
      var x = st.uses[q];
      if (typeof x === 'string') { x = st.names[x]; if (x === undefined) return UNBOUNDED; }
      if (!(x >= 1 && x <= st.count) || st.quant[x] === true) return UNBOUNDED;
      var w = st.width[x], m = st.muls[q];
      if (!(w < Infinity) || !(m < Infinity)) return UNBOUNDED;
      total += w * m;
      repeats += m;
    }
    return { w: total, k: repeats, lb: false };
  }
  function peek(st, d) { return st.i + d < st.n ? rapply(codeAt, st.s, [st.i + d]) : -1; }
  /** Alternatives up to a ")" or the end: the widest of them. */
  function alternatives(st, depth) {
    if (depth > 64) { st.bad = true; return Infinity; }
    var most = 0;
    for (;;) {
      var w = sequence(st, depth);
      if (w > most) most = w;
      if (st.bad || peek(st, 0) !== 124) return most;
      // A choice the engine can back into: a backreference after it is not bounded by its width (D-72).
      st.choices++;
      st.i++;
    }
  }
  function sequence(st, depth) {
    var total = 0;
    for (;;) {
      var c = peek(st, 0);
      if (c < 0 || c === 124 || c === 41 || st.bad) return total;
      var before = st.count, used = st.nu, choices = st.choices, w = atom(st, depth);
      if (st.bad) return total;
      var most = quantifier(st), holds = st.nu > used;
      if (st.quantified) {
        for (var g = before + 1; g <= st.count; g++) st.quant[g] = true;
        if (peek(st, 0) === 63) st.i++;
      }
      if (!st.exact) {
        // The engine chooses how many times: a choice it can back into (D-72), and a backreference in this atom is
        // reached again on each way back, so it is unbounded (R3a.F2-3).
        st.choices++;
        if (holds) st.unsure = true;
      } else if (most !== 1 && holds) {
        // {n}: a backreference in the atom is compared once for each repeat (R3a.F1-1), unless the atom holds a choice,
        // which a later repeat comes after.
        if (most > 1 && st.choices > choices) st.unsure = true;
        for (var u = used; u < st.nu; u++) st.muls[u] = st.muls[u] * most;
      }
      total += most === 0 || w === 0 ? 0 : w * most;
    }
  }
  /**
   * A quantifier at st.i, read: its most repeats (Infinity for no bound, 1 for none). st.quantified tells whether there
   * is one, and st.exact whether the count is fixed (none, {n} or {n,n}), so that the engine has no choice to make.
   */
  function quantifier(st) {
    var c = peek(st, 0);
    st.quantified = true; st.exact = false;
    if (c === 42 || c === 43) { st.i++; return Infinity; }
    if (c === 63) { st.i++; return 1; }
    st.quantified = false; st.exact = true;
    if (c !== 123) return 1;
    var j = st.i + 1, lo = 0, hi = -2, digits = 0;
    for (; j < st.n && rapply(codeAt, st.s, [j]) >= 48 && rapply(codeAt, st.s, [j]) <= 57; j++) { lo = lo * 10 + rapply(codeAt, st.s, [j]) - 48; digits++; }
    if (digits === 0) { if (st.uni) st.bad = true; return 1; }
    if (j < st.n && rapply(codeAt, st.s, [j]) === 44) {
      j++; hi = -1; var d2 = 0, h = 0;
      for (; j < st.n && rapply(codeAt, st.s, [j]) >= 48 && rapply(codeAt, st.s, [j]) <= 57; j++) { h = h * 10 + rapply(codeAt, st.s, [j]) - 48; d2++; }
      if (d2 > 0) hi = h;
    }
    if (!(j < st.n && rapply(codeAt, st.s, [j]) === 125)) { if (st.uni) st.bad = true; return 1; }
    st.i = j + 1;
    st.quantified = true;
    if (hi === -2 || hi === lo) return lo;
    st.exact = false;
    return hi === -1 ? Infinity : hi;
  }
  function atom(st, depth) {
    var c = peek(st, 0), wide = st.uni ? 2 : 1;
    if (c === 94 || c === 36) { st.i++; return 0; }
    if (c === 46) { st.i++; return wide; }
    if (c === 91) return klass(st);
    if (c === 92) return escape(st);
    if (c === 40) {
      st.i++;
      var capture = true, zero = false, behind = false;
      if (peek(st, 0) === 63) {
        var d = peek(st, 1);
        capture = false;
        if (d === 58) st.i += 2;
        else if (d === 61 || d === 33) { st.i += 2; zero = true; }
        else if (d === 60 && (peek(st, 2) === 61 || peek(st, 2) === 33)) { st.i += 3; zero = true; behind = true; }
        else if (d === 60) {
          var close = rapply(indexS, st.s, ['>', st.i + 2]);
          if (close < 0) { st.bad = true; return 0; }
          capture = true;
          var name = rapply(sliceS, st.s, [st.i + 2, close]);
          st.names[name] = st.names[name] === undefined ? st.count + 1 : -1;
          st.i = close + 1;
        } else {
          var j = st.i + 1;
          for (; j < st.n && (rapply(codeAt, st.s, [j]) === 45 || (rapply(codeAt, st.s, [j]) >= 97 && rapply(codeAt, st.s, [j]) <= 122)); j++) {}
          if (!(j < st.n && rapply(codeAt, st.s, [j]) === 58)) { st.bad = true; return 0; }
          st.i = j + 1;
        }
      }
      var num = 0;
      if (capture) { num = ++st.count; st.width[num] = Infinity; }
      // A lookbehind is matched backwards, before the place: a backreference in it is not bounded here (D-72).
      if (behind) st.behind++;
      var w = alternatives(st, depth + 1);
      if (behind) st.behind--;
      if (peek(st, 0) !== 41) { st.bad = true; return 0; }
      st.i++;
      if (capture) st.width[num] = w;
      return zero ? 0 : w;
    }
    // A plain character; in unicode mode a surrogate pair is one atom of two units.
    st.i++;
    if (st.uni && c >= 55296 && c <= 56319 && peek(st, 0) >= 56320 && peek(st, 0) <= 57343) { st.i++; return 2; }
    return 1;
  }
  /** A backreference read: once at a place, unless a choice comes before it or it is in a lookbehind (D-72). */
  function use(st, x) {
    st.muls[st.nu] = 1; st.uses[st.nu] = x; st.nu++;
    if (st.choices > 0 || st.behind > 0) st.unsure = true;
  }
  function isHex(c) { return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102); }
  function escape(st) {
    var d = peek(st, 1);
    if (d < 0) { st.bad = true; return 0; }
    // Counted whatever it turns out to be, so refWidth can compare it with its opening scan (D-72).
    if ((d >= 49 && d <= 57) || d === 107) st.seen++;
    if (d >= 49 && d <= 57) {
      var j = st.i + 1, num = 0;
      for (; j < st.n && rapply(codeAt, st.s, [j]) >= 48 && rapply(codeAt, st.s, [j]) <= 57; j++) num = num * 10 + rapply(codeAt, st.s, [j]) - 48;
      use(st, num); st.i = j;
      return Infinity;
    }
    if (d === 107 && peek(st, 2) === 60) {
      var close = rapply(indexS, st.s, ['>', st.i + 3]);
      if (close < 0) { st.bad = true; return 0; }
      use(st, rapply(sliceS, st.s, [st.i + 3, close])); st.i = close + 1;
      return Infinity;
    }
    if (d === 98 || d === 66) { st.i += 2; return 0; }
    if ((d === 112 || d === 80) && st.uni && peek(st, 2) === 123) {
      var end = rapply(indexS, st.s, ['}', st.i + 3]);
      if (end < 0) { st.bad = true; return 0; }
      st.i = end + 1;
      return 2;
    }
    if (d === 117 && st.uni && peek(st, 2) === 123) {
      var e2 = rapply(indexS, st.s, ['}', st.i + 3]);
      if (e2 < 0) { st.bad = true; return 0; }
      st.i = e2 + 1;
      return 2;
    }
    // \\uHHHH, \\xHH and \\cX as the engine reads them (Manager's re-check at 2fad38f, (a)). Without the u flag, a \\u or
    // \\x not followed by its hex digits is the letter alone, and a \\c not followed by a letter is a backslash, after
    // which the c is read as a character; with u these are syntax errors, which no compiled pattern holds.
    if (d === 117) {
      if (isHex(peek(st, 2)) && isHex(peek(st, 3)) && isHex(peek(st, 4)) && isHex(peek(st, 5))) { st.i += 6; return 1; }
      if (st.uni) { st.bad = true; return 0; }
      st.i += 2; return 1;
    }
    if (d === 120) {
      if (isHex(peek(st, 2)) && isHex(peek(st, 3))) { st.i += 4; return 1; }
      if (st.uni) { st.bad = true; return 0; }
      st.i += 2; return 1;
    }
    if (d === 99) {
      var l = peek(st, 2);
      if ((l >= 65 && l <= 90) || (l >= 97 && l <= 122)) { st.i += 3; return 1; }
      if (st.uni) { st.bad = true; return 0; }
      st.i += 1; return 1;
    }
    st.i += 2;
    return (d === 68 || d === 87 || d === 83) && st.uni ? 2 : 1;
  }
  /**
   * A class: one character (two units in unicode mode). Read only without the v flag: refWidth returns before the
   * reading for any v pattern (D-88), so the reading has no v branches (R3a.F4-2); a v class with strings or a nested
   * class would need them, and the reading must not be run on a v pattern without them.
   */
  function klass(st) {
    var depth = 0;
    for (; st.i < st.n; st.i++) {
      var c = rapply(codeAt, st.s, [st.i]);
      if (c === 92) {
        var d = peek(st, 1);
        if ((d >= 49 && d <= 57) || d === 107) st.seen++;
        st.i++;
        continue;
      }
      if (c === 91 && depth === 0) { depth++; continue; }
      if (c === 93) { depth--; if (depth === 0) { st.i++; return st.uni ? 2 : 1; } }
    }
    st.bad = true;
    return 0;
  }
  /** What one exec may compare, charged before the call: see builtinExec above. */
  function chargeTries(info, rest, sticky, len) {
    // With a backreference that may sit in a lookbehind, the engine also tries the place at the text's end, and the
    // backreference compares the text before the place: the whole text bounds it (R3a.F2-2, D-74).
    var places = sticky ? 1 : info.lb ? rest + 1 : rest, m = info.n < rest ? info.n : rest, span = info.lb ? len : rest;
    search(places, m);
    // A group of no bound compares up to the rest of the text at each length it backtracks through, even in one
    // sticky try: the rest squared (D-61); with a lookbehind, the whole text squared.
    if (info.w === Infinity) search(span, span);
    // Each backreference compares at most the rest of the text, once for each repeat (R3a.F1-1): k times the rest.
    // Only for a pattern with no choice before a backreference and none in a lookbehind (refWidth, D-72).
    else if (info.w > 0) search(places, info.w < info.k * rest ? info.w : info.k * rest);
    // A property of strings is tried string by string at each place, whatever its source's length (RM3a.R3-1), the
    // place at the text's end too: an empty text, or lastIndex at the end, is still one place (TR3b-2, D-99).
    if (info.sp > 0) charge((sticky ? 1 : rest + 1) * info.sp * NF.compile.stringPropertyPlace);
  }
  var NO_VALUE = {};
  function builtinExec(R, S) {
    var li = R.lastIndex, old = NO_VALUE;
    if (typeof li !== 'number') {
      var num = toLength(li);
      // A number that cannot be written back (R3b.F4b-1, D-154): the engine reads lastIndex again, and a valueOf may
      // answer another number, so the places are charged from the text's start, the most it can try.
      if (rapply(rSet, undefined, [R, 'lastIndex', num])) old = li;
      else num = 0;
      li = num;
    }
    var sticky = rapply(reSticky, R, []), global = rapply(reGlobal, R, []), start = 0;
    if ((sticky || global) && li > 0) start = li > S.length ? S.length : toInt(li);
    var info = sourceInfo(R), rest = S.length - start, before = compiles;
    chargeTries(info, rest, sticky, S.length);
    var r;
    try { r = rapply(realExec, R, [S]); }
    catch (e) {
      if (compiles !== before) chargeTries(sourceInfo(R), rest, false, S.length);
      chars(rest);
      throw e;
    }
    // A compile ran inside the call: the valueOf of a lastIndex that cannot be written (R3a.3-2). No bot code runs
    // between the call's return and this charge.
    if (compiles !== before) chargeTries(sourceInfo(R), rest, false, S.length);
    if (old !== NO_VALUE && !(sticky || global)) rapply(rSet, undefined, [R, 'lastIndex', old]);
    var n = r === null ? (sticky ? (info.n < rest ? info.n : rest) : rest) : r.index + r[0].length - start;
    if (r !== null) for (var i = 0; i < r.length; i++) if (typeof r[i] === 'string') n += r[i].length;
    chars(n);
    // With d, the indices the result holds (R3b.F1-1, D-93), as the native path charges them.
    if (r !== null) { var ia = compiles !== before ? sourceInfo(R) : info; if (ia.d) execArrays(ia, 1, rest); }
    return r;
  }
  /** RegExpExec: the object's own exec when it is callable, otherwise the charged built-in, never the native one. */
  function regExpExec(R, S, branded) {
    var exec = R.exec;
    if (exec === execW && (branded || hasMatcher(R))) return builtinExec(R, S);
    if (typeof exec === 'function') {
      var r = rapply(exec, R, [S]);
      if (r !== null && !isObj(r)) throw new TypeErr('exec must return an object or null');
      return r;
    }
    if (!hasMatcher(R)) throw new TypeErr('not a RegExp');
    return builtinExec(R, S);
  }
  /** AdvanceStringIndex. */
  function advance(S, i, unicode) {
    if (!unicode || i + 1 >= S.length) return i + 1;
    var c = rapply(codeAt, S, [i]);
    if (c < 55296 || c > 56319) return i + 1;
    var d = rapply(codeAt, S, [i + 1]);
    return d >= 56320 && d <= 57343 ? i + 2 : i + 1;
  }
  function same(a, b) { return a === b ? a !== 0 || 1 / a === 1 / b : a !== a && b !== b; }
  function thisObject(v) { if (!isObj(v)) throw new TypeErr('not an object'); return v; }
  /** SpeciesConstructor, read once each, as the language does; the default is RegExp as a bot sees it, which charges a compile. */
  function speciesOf(O, dflt) {
    var C = O.constructor;
    if (C === undefined) return dflt;
    if (!isObj(C)) throw new TypeErr('constructor is not an object');
    var Sp = C[symSpecies];
    if (Sp === undefined || Sp === null) return dflt;
    if (isConstructor(Sp)) return Sp;
    throw new TypeErr('species is not a constructor');
  }
  // Every method that matches is written from the language's steps (ECMA-262, RegExp.prototype), so every match is
  // made by RegExpExec above, and the matchers that split and matchAll make are made by the species read here
  // (R3a.2-1): the engine's own SpeciesConstructor would take the intrinsic RegExp, and its own RegExpExec the
  // intrinsic exec, neither of which any wrapper sees.
  var execW = { exec(string) { if (!hasMatcher(this)) throw new TypeErr('not a RegExp'); return builtinExec(this, toStr(string)); } }.exec;
  var RE_METHODS = {
    test(string) { return regExpExec(thisObject(this), toStr(string)) !== null; },
    toString() { var R = thisObject(this), p = toStr(R.source), f = toStr(R.flags); chars(p.length + f.length); return '/' + p + '/' + f; },
    [symSearch](string) {
      var rx = thisObject(this), S = toStr(string), prev = rx.lastIndex;
      if (!same(prev, 0)) rx.lastIndex = 0;
      var r = regExpExec(rx, S), cur = rx.lastIndex;
      if (!same(cur, prev)) rx.lastIndex = prev;
      return r === null ? -1 : r.index;
    },
    [symMatch](string) {
      var c0 = compiles;
      // CR-12: a global match on an ordinary RegExp, natively; each match listed is charged after (AC-89's items). A
      // pattern with a named group stays native too: the groups object the engine builds at each match is charged
      // after, by the matches made, with no bot code between (R3b.3-2, D-89; D-84 had sent it to the language's steps),
      // and so are each match's captures and, with d, its indices (R3b.F1-1, D-93).
      if (typeof string === 'string' && ordinaryRE(this) && rapply(reGlobal, this, [])) {
        var im = sourceInfo(this);
        chargeNative(this, string);
        chars(string.length);
        var nm = natively(this, NATIVE_MATCH, [string], c0);
        // The exec result's captures and, with d, its indices at each match (R3b.F1-1, D-93), with the groups objects.
        if (nm !== null) { items(nm.length); execArrays(im, nm.length, string.length); }
        return nm;
      }
      var rx = thisObject(this), S = toStr(string), bits = flagBits(toStr(rx.flags));
      if (!(bits & 1)) return regExpExec(rx, S);
      var unicode = (bits & 2) !== 0, A = [], n = 0, branded = hasMatcher(rx);
      rx.lastIndex = 0;
      for (;;) {
        var r = regExpExec(rx, S, branded);
        if (r === null) return n === 0 ? null : A;
        var m = toStr(r[0]);
        dataProp(A, n++, m);
        if (m === '') rx.lastIndex = advance(S, toLength(rx.lastIndex), unicode);
      }
    },
    [symReplace](string, replaceValue) {
      var c0 = compiles;
      // CR-12: a global replace with a text on an ordinary RegExp, natively; the text made is charged after.
      if (typeof string === 'string' && typeof replaceValue === 'string' && ordinaryRE(this) && rapply(reGlobal, this, [])) {
        // Each "$" of the template is read at every match the call can make, at most one a place and one at the end
        // (R3b.2-1, D-84): charged before, no bot code between.
        var refs = dollars(replaceValue), ir = sourceInfo(this);
        if (refs > 0) chars(refs * (string.length + 1) * NF.charsPerDollarRef);
        if (ir.ng > 0 || ir.d) {
          // A pattern with a named group stays native (R3b.3-2, D-89), and so does one with the d flag (R3b.F1-1, D-93):
          // its matches are counted first with the engine's own global match on the same RegExp, charged as match is.
          // It starts at lastIndex 0 and leaves it at 0, as the replace does. Then what each match builds (its
          // captures, indices and groups objects, by the count and again by the replace) and each "$<" search of the
          // template are charged before the replace, so a throw inside the replace skips no charge.
          chargeNative(this, string);
          chars(string.length);
          var cm = natively(this, NATIVE_MATCH, [string], c0), cn = cm === null ? 0 : cm.length;
          items(cn);
          execArrays(ir, 2 * cn, string.length);
          if (ir.ng > 0 && refs > 0 && cn > 0) chars(cn * namedRefReach(replaceValue));
        } else if (unpricedGroups(ir, string.length) > 0) {
          // Unnamed capture groups without d, more than the place's charge prices (R3b.F1-1, D-93): each match builds
          // an entry for each group. The matches are at most the places, so that bound is charged before; it needs no
          // count, and a pattern no longer than its text pays nothing more.
          chars((string.length + 1) * unpricedGroups(ir, string.length) * NF.charsPerCapture);
        }
        chargeNative(this, string);
        var nr = natively(this, NATIVE_REPLACE, [string, replaceValue], c0);
        chars(nr.length);
        // A match that removes or shortens its text does work the text made does not show. Each such match takes at
        // least one character away, so the characters taken away bound their number; no bot code between (R3b.1-2,
        // D-77). A match that keeps or grows its text is in the text made.
        if (nr.length < string.length) chars((string.length - nr.length) * NF.charsPerRemovedMatch);
        return nr;
      }
      var rx = thisObject(this), S = toStr(string), len = S.length, fn = typeof replaceValue === 'function', tpl = fn ? '' : toStr(replaceValue);
      var bits = flagBits(toStr(rx.flags)), global = (bits & 1) !== 0, unicode = (bits & 2) !== 0;
      if (global) rx.lastIndex = 0;
      var results = objCreate(null), n = 0, branded = hasMatcher(rx);
      for (;;) {
        var r = regExpExec(rx, S, branded);
        if (r === null) break;
        results[n++] = r;
        if (!global) break;
        var r0 = r[0];
        if ((typeof r0 === 'string' ? r0 : toStr(r0)) === '') rx.lastIndex = advance(S, toLength(rx.lastIndex), unicode);
      }
      // No match: the text itself, as accumulatedResult plus the whole text would be.
      if (n === 0) return S;
      // A template without "$" is itself for every match: searched once.
      if (!fn && tpl.length > 16) search(tpl.length, 1);
      var plain = !fn && rapply(indexS, tpl, ['$']) < 0, out = '', next = 0;
      for (var k = 0; k < n; k++) {
        // The built-in exec's result has a whole length and index: read as they are, others through the conversions.
        var res = results[k], rl = res.length, count = (rl === 1 ? 1 : toLength(rl)) - 1, m0 = res[0], matched = typeof m0 === 'string' ? m0 : toStr(m0), ri = res.index, pos = typeof ri === 'number' && ri >= 0 && ri % 1 === 0 ? ri : toInt(+ri), caps = NO_CAPTURES;
        pos = pos < 0 ? 0 : pos > len ? len : pos;
        if (count > 0) { caps = []; for (var c = 1; c <= count; c++) { var cap = res[c]; dataProp(caps, c - 1, cap === undefined ? cap : toStr(cap)); } }
        var named = res.groups, rep;
        if (fn) {
          var args = [matched];
          for (var a = 0; a < caps.length; a++) dataProp(args, a + 1, caps[a]);
          dataProp(args, args.length, pos);
          dataProp(args, args.length, S);
          if (named !== undefined) dataProp(args, args.length, named);
          rep = toStr(rapply(replaceValue, undefined, args));
        } else {
          if (named !== undefined) named = toObject(named);
          rep = plain ? tpl : substitute(matched, S, pos, caps, named, tpl);
        }
        // The text before the match and the replacement, charged before they are copied.
        if (pos >= next) { chars(pos - next + rep.length); out = out + (pos > next ? rapply(sliceS, S, [next, pos]) : '') + rep; next = pos + matched.length; }
      }
      return next >= len ? out : out + part(S, next, len);
    },
    [symSplit](string, limit) {
      var c0 = compiles;
      // CR-12: a split of a text on an ordinary RegExp, natively: the places it tries and the text read before, its
      // pieces after (AC-89's items).
      if (typeof string === 'string' && (limit === undefined || typeof limit === 'number') && ordinaryRE(this)) {
        var is = sourceInfo(this);
        chargeNative(this, string);
        chars(string.length);
        var ns = natively(this, NATIVE_SPLIT, limit === undefined ? [string] : [string, limit], c0);
        items(ns.length);
        // Each successful exec builds the whole result (R3b.F1-1, D-93; and the groups object, Manager's row at
        // bc26a5a). An exec that makes a piece adds at least one piece, and between two such execs at most one succeeds
        // without one (an empty match where the last piece ended), so the successful execs are at most twice the
        // pieces, plus one. Not divided by the groups: their count may be over (R3b.F2-3, D-142).
        if (is.g > 0 || is.d) execArrays(is, 2 * ns.length + 1, string.length);
        return ns;
      }
      var rx = thisObject(this), S = toStr(string), C = speciesOf(rx, RegExpW), flags = toStr(rx.flags), bits = flagBits(flags), unicode = (bits & 2) !== 0;
      var newFlags = flags;
      if (!(bits & 4)) { chars(flags.length + 1); newFlags = flags + 'y'; }
      var splitter = rconstruct(C, [rx, newFlags]), A = [], n = 0, lim = limit === undefined ? 4294967295 : limit >>> 0;
      if (lim === 0) return A;
      var size = S.length, branded = hasMatcher(splitter);
      if (size === 0) { if (regExpExec(splitter, S, branded) === null) dataProp(A, 0, S); return A; }
      var p = 0, q = 0;
      while (q < size) {
        splitter.lastIndex = q;
        var z = regExpExec(splitter, S, branded);
        if (z === null) { q = advance(S, q, unicode); continue; }
        var e = toLength(splitter.lastIndex);
        if (e > size) e = size;
        if (e === p) { q = advance(S, q, unicode); continue; }
        dataProp(A, n++, part(S, p, q));
        if (n === lim) return A;
        p = e;
        var count = toLength(z.length) - 1;
        for (var i = 1; i <= count; i++) { dataProp(A, n++, z[i]); if (n === lim) return A; }
        q = p;
      }
      dataProp(A, n, part(S, p, size));
      return A;
    },
    [symMatchAll](string) {
      var R = thisObject(this), S = toStr(string), C = speciesOf(R, RegExpW), flags = toStr(R.flags);
      var matcher = rconstruct(C, [R, flags]);
      matcher.lastIndex = toLength(R.lastIndex);
      var it = objCreate(RSIP);
      var bits = flagBits(flags);
      rapply(wmSet, matchAllState, [it, { R: matcher, S: S, global: (bits & 1) !== 0, unicode: (bits & 2) !== 0, done: false }]);
      return it;
    },
  };
  /**
   * CR-12, AC-99: the native path. An ordinary RegExp, called with a text (and a text replacement, or a number
   * limit), is split, replaced or matched by the engine's own method, which makes no JavaScript call at each place it
   * tries, so an ordinary line costs about its native work. Ordinary (AC-99 (c)): a RegExp of this realm, neither a
   * subclass nor a Proxy, extensible, with a writable lastIndex holding a number and no other own key (R3b.F2-1,
   * D-140: the twin's constructor reads Symbol.match), and whose prototype's exec, flags and flag getters,
   * constructor, species and matcher methods are the ones the bootstrap took. The engine's method then runs on the RegExp's private twin (natively, D-97), whose
   * prototype is PRIV: it holds the engine's own exec, getters and methods and a private constructor for split's
   * matcher, so the engine reads only those and runs no bot code, and no charge can be skipped (D-61). Every other
   * call takes the JavaScript steps. The check runs no bot code (R3b.F3-1, D-146), nor does the reading (its records
   * have every field they are read by as their own, R3b.F4-1, D-151), so none runs from the check to the engine's
   * return. The suite's class scan (m3b-fix2.test.ts) holds one part of that: no read or write of a name the
   * bootstrap or the engine uses falls to Object.prototype, on the calls it makes (R3b.F4b-2, D-155).
   * Charged before the call by the places tried times the pattern (R3a.3-1's bound, with the backreference's) and,
   * for split and match, the text read; after it, by the pieces or matches listed (AC-89's items) and, for replace,
   * the text made. The constants are AC-89's; the ratio of native time to charge is in D-66 (AC-99 (g)).
   */
  var NATIVE_SPLIT = REP[symSplit], NATIVE_REPLACE = REP[symReplace], NATIVE_MATCH = REP[symMatch], NATIVE_SEARCH = REP[symSearch], NATIVE_MATCHALL = REP[symMatchAll];
  var reFlagsGet = gd(REP, 'flags').get, PRIV = objCreate(null);
  var PLAIN_GETTERS = objCreate(null);
  ['flags', 'global', 'ignoreCase', 'multiline', 'dotAll', 'unicode', 'unicodeSets', 'sticky', 'hasIndices', 'source'].forEach(function (k) {
    var d = gd(REP, k);
    if (d !== undefined) { PLAIN_GETTERS[k] = d.get; defProp(PRIV, k, { get: d.get }); }
  });
  function PrivC(p, f) {
    var src = rapply(reSource, p, []);
    heavy(src.length);
    charge(compileCost(src, f));
    return rconstruct(RealRE, [p, f], PrivC);
  }
  defProp(PrivC, 'prototype', { value: PRIV });
  defProp(PrivC, symSpecies, { value: PrivC });
  defProp(PRIV, 'constructor', { value: PrivC });
  defProp(PRIV, 'exec', { value: realExec });
  defProp(PRIV, symSplit, { value: NATIVE_SPLIT });
  defProp(PRIV, symReplace, { value: NATIVE_REPLACE });
  defProp(PRIV, symMatch, { value: NATIVE_MATCH });
  defProp(PRIV, symSearch, { value: NATIVE_SEARCH });
  defProp(PRIV, symMatchAll, { value: NATIVE_MATCHALL });
  function protoValue(k) { var d = gd(REP, k); return d === undefined ? undefined : d.value; }
  function protoGetter(k) { var d = gd(REP, k); return d === undefined ? undefined : d.get; }
  function ordinaryRE(R) {
    // R3b.F3-1 (D-146): no bot code runs in this check. Each descriptor read below is an object of Object.prototype's,
    // so with no own value or get there (Object.prototype's own prototype is null and cannot change), a field the
    // descriptor lacks reads undefined, not a getter of the bot's (doors (d) and (e): a member made the other kind).
    // Read first, so every read after it is plain; the prototype is then held by getProto, so (f) has no code to run.
    if (gd(OP, 'value') !== undefined || gd(OP, 'get') !== undefined) return false;
    if (!hasMatcher(R) || getProto(R) !== REP || !rIsExt(R)) return false;
    var li = gd(R, 'lastIndex');
    if (li === undefined || typeof li.value !== 'number' || li.writable !== true) return false;
    // No own key but lastIndex, symbols included (R3b.F2-1, D-140; R3b.F3-1, D-146): nothing of the bot's is read on the
    // RegExp itself. One native call, with no bot code (the RegExp is no Proxy: it has the matcher).
    if (rOwnKeys(R).length !== 1) return false;
    if (protoValue('exec') !== execW || protoValue('constructor') !== RegExpW || protoGetter('flags') !== PLAIN_GETTERS.flags) return false;
    if (protoGetter('global') !== PLAIN_GETTERS.global || protoGetter('ignoreCase') !== PLAIN_GETTERS.ignoreCase || protoGetter('multiline') !== PLAIN_GETTERS.multiline) return false;
    if (protoGetter('dotAll') !== PLAIN_GETTERS.dotAll || protoGetter('unicode') !== PLAIN_GETTERS.unicode || protoGetter('unicodeSets') !== PLAIN_GETTERS.unicodeSets) return false;
    if (protoGetter('sticky') !== PLAIN_GETTERS.sticky || protoGetter('hasIndices') !== PLAIN_GETTERS.hasIndices) return false;
    if (protoValue(symMatch) !== RE_METHODS[symMatch] || protoValue(symReplace) !== RE_METHODS[symReplace] || protoValue(symSplit) !== RE_METHODS[symSplit]) return false;
    if (protoValue(symSearch) !== RE_METHODS[symSearch] || protoValue(symMatchAll) !== RE_METHODS[symMatchAll]) return false;
    var sp = gd(RegExpW, symSpecies);
    return sp !== undefined && sp.get === speciesGetter;
  }
  /**
   * The engine's own method on an ordinary RegExp, run on its private twin (TR3a-2, D-97): a RegExp made by PrivC from
   * it, with PRIV as its prototype from birth, kept for it in a map of the bootstrap's and dropped where compile drops
   * the cached reading. The bot's RegExp is never given PRIV, so a fuel stop inside the engine, even one a native step
   * turns into an error the bot catches, leaves nothing of the engine's within its reach. Made from a RegExp with no
   * flags given, the twin takes the compiled pattern as it is (the engine compiles nothing; its source's reading is
   * charged already). lastIndex is copied in before the call and back after.
   */
  var twins = new RealWM();
  /**
   * A backstop (R3b.F3-1, D-146; R3b.F4-2, D-152): c0 is the compiles count the caller read before its check. No bot
   * code runs from there to the engine's call, so none can compile; should something have, the engine is not run on a
   * pattern the charge did not see, and the RegExp's reading and twin are dropped first, so no later call finds them.
   */
  function stale(R) {
    rapply(wmDelete, sources, [R]); rapply(wmDelete, twins, [R]); lastR = undefined;
    throw new TypeErr('the RegExp was compiled during the call');
  }
  function natively(R, f, args, c0) {
    if (compiles !== c0) stale(R);
    var T = rapply(wmGet, twins, [R]);
    if (T === undefined) { T = rconstruct(RealRE, [R], PrivC); rapply(wmSet, twins, [R, T]); }
    if (compiles !== c0) stale(R);
    T.lastIndex = R.lastIndex;
    var r = rapply(f, T, args);
    // Reflect.set, which does not throw: the callers' charges after the call never wait on this write (R3b.F2-1).
    rapply(rSet, undefined, [R, 'lastIndex', T.lastIndex]);
    return r;
  }
  /** What a native split, replace or match compares, charged before: the places it tries times the pattern (R3a.3-1). */
  function chargeNative(R, S) { chargeTries(sourceInfo(R), S.length, false, S.length); }
  put(REP, 'exec', execW, 1);
  ['test', 'toString', symSearch, symMatch, symReplace, symSplit, symMatchAll].forEach(function (k) { put(REP, k, RE_METHODS[k], REP[k].length); });
  // %RegExpStringIteratorPrototype%, in JavaScript too: its next is a RegExpExec.
  var RSIP = objCreate(getProto(getProto([][symIter]()))), matchAllState = new RealWM();
  put(RSIP, 'next', { next() {
    var st = isObj(this) ? rapply(wmGet, matchAllState, [this]) : undefined;
    if (st === undefined) throw new TypeErr('not a RegExp String Iterator');
    if (st.done) return { value: undefined, done: true };
    var r = regExpExec(st.R, st.S);
    if (r === null) { st.done = true; return { value: undefined, done: true }; }
    if (!st.global) st.done = true;
    else if (toStr(r[0]) === '') st.R.lastIndex = advance(st.S, toLength(st.R.lastIndex), st.unicode);
    return { value: r, done: false };
  } }.next, 0);
  defProp(RSIP, symTag, { value: 'RegExp String Iterator', writable: false, enumerable: false, configurable: true });
  G.RegExp = RegExpW;
  defProp(G, 'RegExp', { enumerable: false });
  // JSON: parse by the text's length, before; stringify visits every value through a replacer, a fueled call, and
  // charges each key and string, a String or Number object by its value (R3a.1-2), and each object by its own keys,
  // which the native walk lists (Manager's re-check, point 4). A replacer list and a reviver are done in JavaScript.
  var realStringify = JSON.stringify, jsonParse = JSON.parse, strValueOf = SP.valueOf, numValueOf = Number.prototype.valueOf, boolValueOf = Boolean.prototype.valueOf;
  function brand(v, f) { try { rapply(f, v, []); return true; } catch (e) { return false; } }
  // Only a String object can make long text: a Number or Boolean object serializes to a few characters. A String
  // object always has an own length that cannot be written or deleted, so an object without one is passed on as it
  // is, and only the rest pay for the brand check, which throws for anything else.
  function wrapperValue(x) {
    if (!isObj(x) || isArr(x)) return x;
    var d = gopd(x, 'length');
    if (d === undefined || d.writable !== false || d.configurable !== false) return x;
    if (!brand(x, strValueOf)) return x;
    return toStr(x);
  }
  function jsonChars(n) { heavy(n); }
  function revive(holder, name, reviver) {
    var val = holder[name];
    if (isObj(val)) {
      var keys = isArr(val) ? null : enumerable(val, 0), len = keys === null ? toLength(val.length) : keys.length;
      for (var i = 0; i < len; i++) {
        var k = keys === null ? Str(i) : keys[i], v = revive(val, k, reviver);
        if (v === undefined) rDelete(val, k);
        else { DD.value = v; rDefine(val, k, DD); DD.value = undefined; }
      }
    }
    return rapply(reviver, holder, [name, val]);
  }
  defProp(JSON, 'parse', { value: { parse(text, reviver) {
    var t = toStr(text);
    jsonChars(t.length);
    var v = rapply(jsonParse, JSONO, [t]);
    if (typeof reviver !== 'function') return v;
    // The reviver's walk, in JavaScript: the native one lists every key of every object it reaches, those the
    // reviver put there too.
    var root = {};
    dataProp(root, '', v);
    return revive(root, '', reviver);
  } }.parse, writable: true, configurable: true });
  function chargedStringify(value, replacer, space) {
    if (isArr(replacer)) return listStringify(value, replacer, space);
    var user = typeof replacer === 'function' ? replacer : null;
    var visit = function (k, v) {
      jsonChars(k.length);
      var x = wrapperValue(user ? rapply(user, this, [k, v]) : v);
      if (typeof x === 'string') jsonChars(x.length);
      else if (isObj(x) && typeof x !== 'function' && !isArr(x)) keysOf(x);
      return x;
    };
    return rapply(realStringify, JSONO, [value, visit, space]);
  }
  /**
   * JSON.stringify with a replacer list, in JavaScript from the language's steps (R3a.2-1): the native method removes
   * the list's repeats pair by pair, and looks up every listed key on every object it visits, neither of which a
   * visitor sees.
   */
  function listStringify(value, replacer, space) {
    var list = objCreate(null), nl = 0, seen = new RealSet(), len = toLength(replacer.length);
    for (var i = 0; i < len; i++) {
      var v = replacer[i], item;
      if (typeof v === 'string') item = v;
      else if (typeof v === 'number') item = Str(v);
      else if (isObj(v) && (brand(v, strValueOf) || brand(v, numValueOf))) item = toStr(v);
      else item = undefined;
      if (item !== undefined && !rapply(setHas, seen, [item])) { rapply(setAdd, seen, [item]); list[nl++] = item; }
    }
    var gap = '', indent = '', stack = objCreate(null), depth = 0;
    if (isObj(space)) { if (brand(space, numValueOf)) space = +space; else if (brand(space, strValueOf)) space = toStr(space); }
    if (typeof space === 'number') { var w = toInt(space); gap = w >= 1 ? rapply(sliceS, '          ', [0, w > 10 ? 10 : w]) : ''; }
    else if (typeof space === 'string') gap = space.length > 10 ? rapply(sliceS, space, [0, 10]) : space;
    function quote(s) { jsonChars(s.length); return rapply(realStringify, JSONO, [s]); }
    /**
     * The parts joined as the language joins them, with the indent of this level and the one around it. Each part
     * was charged when it was made (a quoted text by its length, a number's text is short), so a join charges only
     * the separators it adds: nested text is not charged again at each level (R3a.3-3 (2)). The joins are the
     * operator's ropes, read once by whoever reads the result (CR-10).
     */
    function joined(parts, n, open, close, stepback) {
      if (n === 0) return open + close;
      var sep = gap === '' ? ',' : ',\\n' + indent, out = open + (gap === '' ? '' : '\\n' + indent) + parts[0];
      for (var j = 1; j < n; j++) { chars(sep.length); out = out + sep + parts[j]; }
      chars(stepback.length);
      return out + (gap === '' ? '' : '\\n' + stepback) + close;
    }
    function prop(x, key) {
      if (isObj(x)) { var tj = x.toJSON; if (typeof tj === 'function') x = rapply(tj, x, [key]); }
      if (isObj(x)) {
        if (brand(x, numValueOf)) x = +x;
        else if (brand(x, strValueOf)) x = toStr(x);
        else if (brand(x, boolValueOf)) x = rapply(boolValueOf, x, []);
      }
      if (x === null) return 'null';
      if (x === true) return 'true';
      if (x === false) return 'false';
      if (typeof x === 'string') return quote(x);
      if (typeof x === 'number') return x === x && x !== Infinity && x !== -Infinity ? Str(x) : 'null';
      if (!isObj(x) || typeof x === 'function') return undefined;
      for (var c = 0; c < depth; c++) if (stack[c] === x) throw new TypeErr('circular reference in JSON.stringify');
      stack[depth++] = x;
      var stepback = indent, parts = objCreate(null), np = 0, out;
      chars(indent.length + gap.length);
      indent = indent + gap;
      if (isArr(x)) {
        var n = toLength(x.length);
        for (var a = 0; a < n; a++) { var sa = prop(x[a], Str(a)); parts[np++] = sa === undefined ? 'null' : sa; }
        out = joined(parts, np, '[', ']', stepback);
      } else {
        for (var b = 0; b < nl; b++) {
          var P = list[b], sb = prop(x[P], P);
          if (sb !== undefined) parts[np++] = quote(P) + (gap === '' ? ':' : ': ') + sb;
        }
        out = joined(parts, np, '{', '}', stepback);
      }
      depth--;
      indent = stepback;
      return out;
    }
    return prop(value, '');
  }
  defProp(JSON, 'stringify', { value: { stringify(value, replacer, space) { return chargedStringify(value, replacer, space); } }.stringify, writable: true, configurable: true });
  // Listing an object's keys: by the number of its own keys, which every listing reads, the ones it leaves out too
  // (Manager's re-check at a762aee, point 4). Reflect.ownKeys is that list, charged by its length after (no bot code
  // runs between; a Proxy's list is charged in its trap, below); keys, values, entries, getOwnPropertyNames and
  // getOwnPropertySymbols are written from the language's steps over it.
  function keysOf(o) { var r = rOwnKeys(o); items(r.length); return r; }
  /** EnumerableOwnProperties: 0 the keys, 1 the values, 2 the entries. */
  function enumerable(o, kind) {
    var ks = keysOf(o), out = [], n = 0;
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      if (typeof k !== 'string') continue;
      var d = gopd(o, k);
      if (d === undefined || !d.enumerable) continue;
      if (kind === 0) dataProp(out, n++, k);
      else { var v = o[k]; dataProp(out, n++, kind === 1 ? v : [k, v]); }
    }
    return out;
  }
  function ownOfType(o, type) { var ks = keysOf(toObject(o)), out = [], n = 0; for (var i = 0; i < ks.length; i++) if (typeof ks[i] === type) dataProp(out, n++, ks[i]); return out; }
  var LISTINGS = {
    keys(o) { return enumerable(toObject(o), 0); },
    values(o) { return enumerable(toObject(o), 1); },
    entries(o) { return enumerable(toObject(o), 2); },
    getOwnPropertyNames(o) { return ownOfType(o, 'string'); },
    getOwnPropertySymbols(o) { return ownOfType(o, 'symbol'); },
  };
  for (var lk in LISTINGS) put(Obj, lk, LISTINGS[lk], 1);
  put(Reflect, 'ownKeys', { ownKeys(o) { if (!isObj(o)) throw new TypeErr('not an object'); return keysOf(o); } }.ownKeys, 1);
  // The key walkers of Manager's list, written in JavaScript from the language's steps, so each key is a step of fuel.
  function toDescriptor(d) {
    if (!isObj(d)) throw new TypeErr('property descriptor must be an object');
    var out = objCreate(null);
    if ('enumerable' in d) out.enumerable = !!d.enumerable;
    if ('configurable' in d) out.configurable = !!d.configurable;
    if ('value' in d) out.value = d.value;
    if ('writable' in d) out.writable = !!d.writable;
    if ('get' in d) { var g = d.get; if (g !== undefined && typeof g !== 'function') throw new TypeErr('invalid getter'); out.get = g; }
    if ('set' in d) { var s = d.set; if (s !== undefined && typeof s !== 'function') throw new TypeErr('invalid setter'); out.set = s; }
    if (('get' in out || 'set' in out) && ('value' in out || 'writable' in out)) throw new TypeErr('cannot have setter/getter and value or writable');
    return out;
  }
  function defineAll(o, props) {
    var p = toObject(props), keys = keysOf(p), list = [];
    for (var i = 0; i < keys.length; i++) { var pd = gopd(p, keys[i]); if (pd !== undefined && pd.enumerable) list[list.length] = [keys[i], toDescriptor(p[keys[i]])]; }
    for (var j = 0; j < list.length; j++) defProp(o, list[j][0], list[j][1]);
    return o;
  }
  var SEALED = objCreate(null), FROZEN = objCreate(null);
  SEALED.configurable = false; FROZEN.configurable = false; FROZEN.writable = false;
  function level(o, frozen, test) {
    if (!isObj(o)) return test ? true : o;
    if (test) {
      if (rIsExt(o)) return false;
      var ks = keysOf(o);
      for (var i = 0; i < ks.length; i++) { var d = gopd(o, ks[i]); if (d !== undefined) { if (d.configurable) return false; if (frozen && 'value' in d && d.writable) return false; } }
      return true;
    }
    if (!rPrevent(o)) throw new TypeErr('cannot prevent extensions');
    var keys = keysOf(o);
    for (var j = 0; j < keys.length; j++) {
      var desc = SEALED;
      if (frozen) { var cur = gopd(o, keys[j]); if (cur === undefined) continue; if ('value' in cur) desc = FROZEN; }
      defProp(o, keys[j], desc);
    }
    return o;
  }
  var O = {
    assign(target) {
      var to = toObject(target);
      for (var i = 1; i < arguments.length; i++) {
        var from = arguments[i];
        if (from === null || from === undefined) continue;
        from = toObject(from);
        var keys = keysOf(from);
        for (var k = 0; k < keys.length; k++) { var d = gopd(from, keys[k]); if (d !== undefined && d.enumerable) { var v = from[keys[k]]; if (!rSet(to, keys[k], v, to)) throw new TypeErr('cannot assign to read only property'); } }
      }
      return to;
    },
    create(proto, props) { if (proto !== null && !isObj(proto)) throw new TypeErr('not a prototype'); var o = objCreate(proto); return props === undefined ? o : defineAll(o, props); },
    defineProperties(o, props) { if (!isObj(o)) throw new TypeErr('not an object'); return defineAll(o, props); },
    getOwnPropertyDescriptors(o) { var obj = toObject(o), keys = keysOf(obj), out = {}; for (var i = 0; i < keys.length; i++) { var d = gopd(obj, keys[i]); if (d !== undefined) dataProp(out, keys[i], d); } return out; },
    freeze(o) { return level(o, true, false); },
    seal(o) { return level(o, false, false); },
    isFrozen(o) { return level(o, true, true); },
    isSealed(o) { return level(o, false, true); },
  };
  for (var ok in O) put(Obj, ok, O[ok], Obj[ok].length);
  // A Proxy's key list: QuickJS checks it for duplicates pair by pair, so it is charged by its length squared, and
  // then against every own key of the target, which it lists again: by that list's length (Manager's re-check, point
  // 4). The charge is in a trap of the bootstrap's that calls the bot's own, read when the operation runs (R3a.1-1).
  // Every other trap is the bot's too, called with the bot's handler as this, as the language does (R3a.2-3).
  function shield(handler) {
    return new RealProxy(handler, { get: function (h, name) {
      var trap = h[name];
      if (typeof trap !== 'function') return trap;
      if (name !== 'ownKeys') return function () { return rapply(trap, h, arguments); };
      return function (target) {
        var copy = listOf(rapply(trap, h, [target])), n = copy.length;
        charge(n * n / NF.comparisonsPerStep);
        keysOf(target);
        return copy;
      };
    } });
  }
  proxyDepth = new RealWM();
  function made(p, target) { rapply(wmSet, proxyDepth, [p, chainOf(target) + 1]); return p; }
  // Bound, as the language's Proxy has no prototype property (a bound function has none); new reaches the function.
  var ProxyW = rapply(Function.prototype.bind, function (target, handler) {
    if (new.target === undefined) throw new TypeErr("Constructor Proxy requires 'new'");
    return made(new RealProxy(target, isObj(target) && isObj(handler) ? shield(handler) : handler), target);
  }, [undefined]);
  defProp(ProxyW, 'name', { value: 'Proxy', configurable: true });
  defProp(ProxyW, 'length', { value: 2, configurable: true });
  put(ProxyW, 'revocable', { revocable(target, handler) { var r = rapply(proxyRevocable, RealProxy, [target, isObj(target) && isObj(handler) ? shield(handler) : handler]); made(r.proxy, target); return r; } }.revocable, 2);
  put(ArrayC, 'isArray', { isArray(v) { return isArr(v); } }.isArray, 1);
  G.Proxy = ProxyW;
  defProp(G, 'Proxy', { enumerable: false });
  // apply and construct build their argument list in a fueled loop (R3a.1-1); bind keeps the native bound function
  // for a few bound arguments and makes one of JavaScript for more, so each call copies them in a fueled loop.
  var FP = Function.prototype, realApply = FP.apply, realBind = FP.bind;
  put(FP, 'apply', { apply(thisArg, args) { if (typeof this !== 'function') throw new TypeErr('not a function'); return args === undefined || args === null ? rapply(this, thisArg, []) : rapply(this, thisArg, listOf(args)); } }.apply, 2);
  put(Reflect, 'apply', { apply(f, thisArg, args) { if (typeof f !== 'function') throw new TypeErr('not a function'); return rapply(f, thisArg, listOf(args)); } }.apply, 3);
  put(Reflect, 'construct', { construct(C, args, nt) { if (!isConstructor(C)) throw new TypeErr('not a constructor'); var t = arguments.length > 2 ? nt : C; if (!isConstructor(t)) throw new TypeErr('not a constructor'); return rconstruct(C, listOf(args), t); } }.construct, 2);
  // Symbol copies its description: by its length, before; and its text, before too, from the description (R3a.1-1).
  var RealSymbol = Symbol, SyP = RealSymbol.prototype, realSymText = SyP.toString, symDesc = gd(SyP, 'description').get;
  function symText(v) { var d = rapply(symDesc, v, []); chars(d === undefined ? 8 : d.length + 8); return rapply(realSymText, v, []); }
  function SymbolW(description) {
    if (new.target !== undefined) throw new TypeErr('Symbol is not a constructor');
    if (description === undefined) return RealSymbol();
    var d = toStr(description);
    chars(d.length);
    return RealSymbol(d);
  }
  rOwnKeys(RealSymbol).forEach(function (k) { if (k !== 'length' && k !== 'name' && k !== 'prototype') defProp(SymbolW, k, gopd(RealSymbol, k)); });
  defProp(SymbolW, 'name', { value: 'Symbol', configurable: true });
  defProp(SymbolW, 'length', { value: 0, configurable: true });
  defProp(SymbolW, 'prototype', { value: SyP, writable: false, enumerable: false, configurable: false });
  defProp(SyP, 'constructor', { value: SymbolW, writable: true, configurable: true });
  put(SyP, 'toString', { toString() { return symText(this); } }.toString, 0);
  G.Symbol = SymbolW;
  defProp(G, 'Symbol', { enumerable: false });
  // Text made by copying text the bot holds: String of a symbol (its description again), before; and, by its length
  // after (the text comes from the bot's getters, which run before the copy): Object.prototype.toString (a
  // Symbol.toStringTag of any length) and Error.prototype.toString (name and message).
  function StringW(value) {
    if (new.target !== undefined) return rconstruct(Str, arguments, new.target === StringW ? Str : new.target);
    if (arguments.length === 0) return '';
    if (typeof value === 'symbol') return symText(value);
    return Str(value);
  }
  rOwnKeys(Str).forEach(function (k) { if (k !== 'length' && k !== 'name' && k !== 'prototype') defProp(StringW, k, gopd(Str, k)); });
  defProp(StringW, 'name', { value: 'String', configurable: true });
  defProp(StringW, 'length', { value: 1, configurable: true });
  defProp(StringW, 'prototype', { value: SP, writable: false, enumerable: false, configurable: false });
  defProp(SP, 'constructor', { value: StringW, writable: true, configurable: true });
  G.String = StringW;
  defProp(G, 'String', { enumerable: false });
  [[OP, 'toString'], [Error.prototype, 'toString']].forEach(function (p) {
    var f = p[0][p[1]];
    put(p[0], p[1], { toString() { items(chainOf(this)); var r = rapply(f, this, []); chars(r.length); return r; } }.toString, 0);
  });
  // Array.prototype.toString (and %TypedArray%.prototype.toString, the same function): join, or when join is not
  // callable the charged Object.prototype.toString, where the engine would call the intrinsic one (R3a.2-1).
  var objToString = OP.toString;
  var arrayToString = { toString() { var o = toObject(this), j = o.join; return typeof j === 'function' ? rapply(j, o, []) : rapply(objToString, o, []); } }.toString;
  put(AP, 'toString', arrayToString, 0);
  defProp(TP, 'toString', { value: arrayToString, writable: true, configurable: true });
  // A function's text is copied out of its source on every call: by its length, after (no bot code runs between).
  var realFnText = FP.toString;
  put(FP, 'toString', { toString() { var r = rapply(realFnText, this, []); chars(r.length); return r; } }.toString, 0);
  var BIND_NATIVE = 16;
  put(FP, 'bind', { bind(thisArg) {
    var target = this;
    if (typeof target !== 'function') throw new TypeErr('not a function');
    if (arguments.length <= BIND_NATIVE + 1) {
      // The native bind copies "bound " and the target's name, read through the bot's getter before the copy: by
      // the name's length, after, as no bot code runs after the copy (R3a.2-1).
      var b = rapply(realBind, target, arguments), nd = gopd(b, 'name');
      if (nd !== undefined && typeof nd.value === 'string') chars(nd.value.length);
      return b;
    }
    var bound = [];
    for (var i = 1; i < arguments.length; i++) bound[i - 1] = arguments[i];
    var f = function () {
      var list = [];
      for (var j = 0; j < bound.length; j++) list[j] = bound[j];
      for (var k = 0; k < arguments.length; k++) list[list.length] = arguments[k];
      return new.target === undefined ? rapply(target, thisArg, list) : rconstruct(target, list, new.target === f ? target : new.target);
    };
    var n = target.length, name = target.name;
    name = typeof name === 'string' ? name : '';
    chars(name.length);
    // The language's length: the target's, made a whole number, less the bound arguments, at least 0 (R3a.3-4).
    var len = typeof n !== 'number' ? 0 : n === Infinity ? Infinity : toInt(n) - bound.length;
    fixedProp(f, 'length', len > 0 ? len : 0);
    fixedProp(f, 'name', 'bound ' + name);
    return f;
  } }.bind, 1);
  // Buffers: by their bytes, before (R3a.1-1); a slice by the bytes it copies, known from the numbers before.
  [[AB, 'ArrayBuffer'], [typeof SharedArrayBuffer === 'function' ? SharedArrayBuffer : undefined, 'SharedArrayBuffer']].forEach(function (pair) {
    var Real = pair[0], name = pair[1];
    if (Real === undefined) return;
    var P = Real.prototype, blen = gd(P, 'byteLength').get, realSlice = P.slice;
    function Buffer(length, options) {
      if (new.target === undefined) return rapply(Real, undefined, []);
      var n = sizeOf(length), args = [n], most = n;
      if (isObj(options)) { var m = options.maxByteLength; if (m !== undefined) { m = sizeOf(m); args[1] = { maxByteLength: m }; if (m > most) most = m; } }
      alloc(most);
      return rconstruct(Real, args, new.target === Buffer ? Real : new.target);
    }
    defProp(Buffer, 'name', { value: name, configurable: true });
    defProp(Buffer, 'length', { value: 1, configurable: true });
    defProp(Buffer, 'prototype', { value: P, writable: false, enumerable: false, configurable: false });
    defProp(P, 'constructor', { value: Buffer, writable: true, configurable: true });
    setProto(Buffer, getProto(Real));
    if (typeof Real.isView === 'function') defProp(Buffer, 'isView', { value: Real.isView, writable: true, configurable: true });
    defProp(Buffer, symSpecies, { get: speciesGetter, configurable: true });
    put(P, 'slice', { slice(a, b) {
      var len = rapply(blen, this, []), x = num(a), y = num(b);
      var from = x === undefined ? 0 : rel(x, len), to = y === undefined ? len : rel(y, len);
      if (to > from) bytes(to - from);
      return rapply(realSlice, this, [x, y]);
    } }.slice, 2);
    ['resize', 'grow', 'transfer', 'transferToFixedLength'].forEach(function (k) {
      var f = P[k];
      if (typeof f !== 'function') return;
      put(P, k, { [k](n) { var size = n === undefined ? rapply(blen, this, []) : sizeOf(n); alloc(size); return rapply(f, this, n === undefined ? [] : [size]); } }[k], f.length);
    });
    G[name] = Buffer;
    defProp(G, name, { enumerable: false });
  });
  // Typed arrays: made from a length by their bytes; from another typed array by its bytes, and by its elements when
  // they are converted to another element type (R3a.2-1); from an iterable or an array-like through a list built in a
  // fueled loop, read once (R3a.1-2). %TypedArray%.from and of are written in JavaScript, so each element is a step of fuel.
  var TA = getProto(Int8Array), abLen = gd(AB.prototype, 'byteLength').get, sabLen = typeof SharedArrayBuffer === 'function' ? gd(SharedArrayBuffer.prototype, 'byteLength').get : null;
  function isBuffer(v) { try { rapply(abLen, v, []); return true; } catch (e) { if (!sabLen) return false; try { rapply(sabLen, v, []); return true; } catch (x) { return false; } } }
  function isTyped(v) { return rapply(taTag, v, []) !== undefined; }
  function listFrom(src) { var fn = method(src, symIter); return fn !== undefined ? valuesOf(src, fn) : listOf(toObject(src)); }
  ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array', 'Float64Array'].forEach(function (name) {
    var Real = G[name];
    if (typeof Real !== 'function') return;
    var bpe = Real.BYTES_PER_ELEMENT;
    var W = function (a, b, c) {
      if (new.target === undefined) return rapply(Real, undefined, []);
      var nt = new.target === W ? Real : new.target;
      if (!isObj(a)) { var n = sizeOf(a); alloc(n * bpe); return rconstruct(Real, [n], nt); }
      // A typed array, then a buffer, as the language tells them apart (no object is both); an array is neither, and is
      // told so without the buffer's brand check, which throws (R3a.3-5 (1)).
      if (isTyped(a)) { var len = rapply(taLength, a, []); bytes(len * bpe); if (rapply(taTag, a, []) !== name) conversions(len); return rconstruct(Real, [a], nt); }
      if (!isArr(a) && isBuffer(a)) return rconstruct(Real, arguments, nt);
      var vals = listFrom(a);
      bytes(vals.length * bpe);
      var t = rconstruct(Real, [vals.length], nt);
      for (var i = 0; i < vals.length; i++) t[i] = vals[i];
      return t;
    };
    defProp(W, 'name', { value: name, configurable: true });
    defProp(W, 'length', { value: 3, configurable: true });
    defProp(W, 'prototype', { value: Real.prototype, writable: false, enumerable: false, configurable: false });
    defProp(W, 'BYTES_PER_ELEMENT', { value: bpe, writable: false, enumerable: false, configurable: false });
    defProp(Real.prototype, 'constructor', { value: W, writable: true, configurable: true });
    setProto(W, TA);
    G[name] = W;
    defProp(G, name, { enumerable: false });
  });
  put(TA, 'from', { from(src, mapFn, thisArg) {
    var C = this;
    if (!isConstructor(C)) throw new TypeErr('not a constructor');
    if (mapFn !== undefined && typeof mapFn !== 'function') throw new TypeErr('not a function');
    var vals = listFrom(src), t = rconstruct(C, [vals.length]);
    if (!isTyped(t)) throw new TypeErr('not a TypedArray');
    for (var i = 0; i < vals.length; i++) t[i] = mapFn ? rapply(mapFn, thisArg, [vals[i], i]) : vals[i];
    return t;
  } }.from, 1);
  put(TA, 'of', { of() { var C = this; if (!isConstructor(C)) throw new TypeErr('not a constructor'); var t = rconstruct(C, [arguments.length]); if (!isTyped(t)) throw new TypeErr('not a TypedArray'); for (var i = 0; i < arguments.length; i++) t[i] = arguments[i]; return t; } }.of, 0);
  // Array.from in JavaScript: an iterable stepped, or an array-like read once, an element a step (R3a.1-2).
  put(ArrayC, 'from', { from(items, mapFn, thisArg) {
    var C = this, mapping = mapFn !== undefined;
    if (mapping && typeof mapFn !== 'function') throw new TypeErr('not a function');
    if (items === null || items === undefined) throw new TypeErr('not an object');
    var fn = method(items, symIter), A, k = 0;
    if (fn !== undefined) {
      A = isConstructor(C) ? rconstruct(C, []) : [];
      var it = rapply(fn, items, []);
      if (!isObj(it)) throw new TypeErr('not an object');
      var next = it.next;
      for (;;) {
        var r = rapply(next, it, []);
        if (!isObj(r)) throw new TypeErr('iterator must return an object');
        if (r.done) break;
        var v = r.value;
        if (mapping) { try { v = rapply(mapFn, thisArg, [v, k]); } catch (e) { var ret = it['return']; if (typeof ret === 'function') try { rapply(ret, it, []); } catch (x) {} throw e; } }
        dataProp(A, k, v);
        k++;
      }
      A.length = k;
      return A;
    }
    var o = toObject(items), len = toLength(o.length);
    A = isConstructor(C) ? rconstruct(C, [len]) : new ArrayC(len);
    for (; k < len; k++) { var x = o[k]; dataProp(A, k, mapping ? rapply(mapFn, thisArg, [x, k]) : x); }
    A.length = len;
    return A;
  } }.from, 1);
  // A native loop that takes an iterator (new Set(xs), a spread) calls its next method: make each step a call of a
  // JavaScript function, which uses fuel; the Map and Set iterators too (R3a.1-1).
  [getProto([][symIter]()), getProto(''[symIter]()), getProto(new Map()[symIter]()), getProto(new Set()[symIter]())].forEach(function (IP) {
    var nextF = IP.next;
    put(IP, 'next', { next() { return rapply(nextF, this, arguments); } }.next, 0);
  });
  // A Map's or a Set's own loops (forEach, and the set methods that walk this set) by its size, before.
  [Map, Set].forEach(function (C) {
    var P = C.prototype, size = gd(P, 'size').get;
    ['forEach', 'isDisjointFrom', 'isSubsetOf', 'isSupersetOf', 'intersection', 'difference', 'symmetricDifference', 'union'].forEach(function (k) {
      var f = P[k];
      if (typeof f !== 'function') return;
      put(P, k, { [k]() { var n = 0; try { n = rapply(size, this, []); } catch (e) {} items(n); return rapply(f, this, arguments); } }[k], f.length);
    });
  });

  // The answer's lists are records with no prototype and a count beside them, and the answer's text is written here
  // from primitives only (TR3a-1, D-95): an index set on a plain array would run a setter a bot put on
  // Array.prototype, and the native JSON of an array reads toJSON from Array.prototype. stringify is given only a
  // text, a number, a boolean or null, for which the language reads no toJSON.
  var out = objCreate(null), nOut = 0, logs = objCreate(null), nLogs = 0, logCount = 0;
  function listText(rec, k) { var t = '['; for (var i = 0; i < k; i++) t += (i ? ',' : '') + stringify(rec[i]); return t + ']'; }
  function commandsText() { var t = '['; for (var i = 0; i < nOut; i++) t += (i ? ',' : '') + listText(out[i], out[i].n); return t + ']'; }
  function answer(head, over, tail) { return '[' + head + ',' + listText(logs, nLogs) + ',' + (over ? 'true' : 'false') + (tail ? ',"E"' : '') + ']'; }
  function cut(v, n) { return v.length > n ? rapply(sliceS, v, [0, n]) : v; }
  /** A thrown value as [message, line], read here so a huge string is never copied out of the interpreter. */
  function describe(e) {
    try {
      // A symbol's description and a function's text can be megabytes: fixed words (R1.1-8).
      if (typeof e === 'symbol') return ['The bot threw a symbol', null];
      if (typeof e === 'function') return ['The bot threw a function', null];
      if (e === null || typeof e !== 'object') {
        return [typeof e === 'string' ? 'The bot threw ' + stringify(cut(e, 200)) : cut('The bot threw ' + Str(e), 214), null];
      }
      var name = e.name, message = e.message, stack = e.stack, line = null;
      if (typeof stack === 'string') {
        stack = cut(stack, 4000);
        var at = rapply(indexS, stack, ['${q}:']);
        if (at >= 0) { line = pInt(rapply(sliceS, stack, [at + ${q.length+1}]), 10); if (line !== line) line = null; }
      }
      return [cut((typeof name === 'string' ? cut(name, 100) : 'Error') + ': ' + (typeof message === 'string' ? cut(message, 300) : ''), 300), line];
    } catch (x) {
      return ['The bot threw an error.', null];
    }
  }
  var rng = (${e>>>0} ^ ${t===0?2246822507:2654435769}) >>> 0;
  function next() { rng = (rng + 0x6d2b79f5) >>> 0; var t = rng; t = imul(t ^ (t >>> 15), t | 1); t ^= t + imul(t ^ (t >>> 7), t | 61); return (t ^ (t >>> 14)) >>> 0; }
  /** Text of a value for a log line: a symbol's is charged, as String's is. */
  function text(v) { return typeof v === 'symbol' ? symText(v) : Str(v); }
  function fmt(v) { if (typeof v === 'string') return v; try { var s = chargedStringify(v); return s === undefined ? text(v) : s; } catch (e) { return text(v); } }
  /**
   * What a command keeps of an argument: a number, a boolean, null or a text of at most 64 characters; anything else
   * becomes null, which the host refuses as it refused the value itself (engine.ts, checkCommand). So the runner's own
   * JSON of the commands never walks an object of the bot's after the call (R3a.1-7).
   */
  function arg(v) { return v === null || typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 64) ? v : null; }
  var api = Object.freeze({
      ${n},
      random: function random(n) { if (typeof n !== 'number' || !(n >= 1) || n > 4294967295 || n % 1 !== 0) return 0; return next() % n; },
      log: function log() {
        if (logCount >= ${r.logLinesPerMatch}) { logCount++; return; }
        var s = '';
        for (var i = 0; i < arguments.length; i++) s += (i ? ' ' : '') + fmt(arguments[i]);
        logs[nLogs++] = s.length > ${r.logLineChars} ? rapply(sliceS, s, [0, ${r.logLineChars}]) : s;
        logCount++;
      }
  });
  // kind 0: load (onStart); 1: a tick; 2: the log lines of the call that ran out of fuel.
  return function run(kind, json) {
    if (kind === 2) return answer('[]', logCount > ${r.logLinesPerMatch}, false);
    out = objCreate(null); nOut = 0; logs = objCreate(null); nLogs = 0;
    var arg = parse(json), failed = null;
    if (kind === 0 && typeof onTick !== 'function') return 'N';
    try {
      if (kind === 0) {
        if (typeof onStart === 'function') onStart(arg);
        // An async onStart is an object here (no Promise, D-24): say so rather than skip it.
        else if (typeof onStart === 'object' && onStart !== null) throw new TypeErr('onStart is not a function');
      }
      else onTick(arg, api);
    } catch (e) {
      failed = describe(e);
    }
    try { new AB(${ai}); } catch (e) { return 'M'; }
    if (failed) return answer(listText(failed, 2), logCount > ${r.logLinesPerMatch}, true);
    return answer(commandsText(), logCount > ${r.logLinesPerMatch}, false);
  };
})()`}function lt(e){if(!e)return null;const t=e.indexOf(`${q}:`);if(t<0)return null;const r=parseInt(e.slice(t+q.length+1),10);return Number.isFinite(r)?r:null}class Be{rt;vm;run=null;used=0;limit=1/0;interrupted=!1;logLines=0;logCut=!1;limits;refused;stackShrunk=!1;usesAsync=!1;usesImport=!1;expectFreeAbort;constructor(t,r){this.limits=r,this.refused=t.refusedGrowths??(()=>0),this.expectFreeAbort=t.expectFreeAbort??(()=>{}),this.rt=t.newRuntime(),this.rt.setMemoryLimit(r.memoryLimitBytes),this.rt.setMaxStackSize(r.maxStackBytes),this.rt.setInterruptHandler(()=>(this.used++,this.used>this.limit?(this.interrupted||(this.interrupted=!0,this.rt.setMaxStackSize(1),this.stackShrunk=!0),!0):!1)),this.vm=this.rt.newContext({intrinsics:qn})}fresh(){this.interrupted=!1,this.stackShrunk&&(this.rt.setMaxStackSize(this.limits.maxStackBytes),this.stackShrunk=!1)}static load(t,r,n){const i=oi(r);if(i!==null)return{ok:!1,status:"bigint",error:{message:"BigInt numbers (like 10n) are not available to bots.",line:i}};const a=new Be(t,n.limits??Ee);try{return a.loadInside(r,n)}catch{return a.dispose(),{ok:!1,status:"memory",error:{message:"The bot ran out of memory while loading.",line:null}}}}loadInside(t,r){const n=this.vm.evalCode(li(r.seed,r.side,this.limits),"bootstrap.js");if(n.error)return n.error.dispose(),this.dispose(),{ok:!1,status:"error",error:{message:"The sandbox could not start.",line:null}};this.run=n.value,this.used=0,this.limit=this.limits.fuelAtLoad,this.fresh(),this.usesAsync=at.test(t),this.usesImport=st(t);const i=this.refused(),a=this.vm.evalCode(t,q,{type:"global"}),s=this.refused()!==i;if(a.error){const l=this.failure(a.error);return this.dispose(),s?{ok:!1,status:"memory",error:{message:"The bot ran out of memory.",line:l.error.line}}:l.status==="error"&&l.error.message.startsWith("SyntaxError")?{ok:!1,status:"syntax",error:l.error}:l}if(a.value.dispose(),s)return this.dispose(),{ok:!1,status:"memory",error:{message:"The bot ran out of memory.",line:null}};if(this.interrupted)return this.dispose(),{ok:!1,status:"fuel",error:{message:"The bot used its whole time budget while loading.",line:null}};const o=this.call(0,JSON.stringify(r.info));if(o.status==="error"&&o.error?.message===ye)return this.dispose(),{ok:!1,status:"error",error:{message:this.usesAsync?Yn:ye,line:null}};if(o.status!=="ok"){this.dispose();const l=o.status==="fuel"?"The bot used its whole time budget while loading.":"The bot could not start.";return{ok:!1,status:o.status,error:o.error??{message:l,line:null}}}return{ok:!0,sandbox:this}}failure(t){if(this.interrupted)return t.dispose(),{ok:!1,status:"fuel",error:{message:"The bot used its whole time budget while loading.",line:null}};const r=this.readError(t);return r.message==="InternalError: out of memory"?{ok:!1,status:"memory",error:{message:"The bot ran out of memory.",line:r.line}}:{ok:!1,status:"error",error:this.explained(r)}}explained(t){const r=t.message,n=r.startsWith("TypeError: ")&&(r.endsWith("not a function")||r===Xn);return r===ti&&this.usesAsync?{message:`${r}. ${Ce}`,line:t.line}:n?this.usesAsync?{message:`${r}. ${Ce}`,line:t.line}:this.usesImport&&r===Kn?{message:`${r}. ${ri}`,line:t.line}:t:t}get mentionsAsync(){return this.usesAsync}readError(t){const r=this.vm;this.limit=this.used+1;try{if(r.typeof(t)==="object"&&r.sameValue(t,r.null))return{message:"The bot threw null",line:null};const n=r.typeof(t);if(n!=="object"){if(n==="string"){const f=r.getProp(t,"length"),u=r.getNumber(f);return f.dispose(),u>200?{message:ni,line:null}:{message:`The bot threw ${JSON.stringify(r.getString(t))}`,line:null}}return n==="number"?{message:`The bot threw ${String(r.getNumber(t))}`,line:null}:n==="boolean"?{message:`The bot threw ${r.dump(t)===!0?"true":"false"}`,line:null}:n==="undefined"?{message:"The bot threw undefined",line:null}:{message:`The bot threw a ${n==="function"?"function":"symbol"}`,line:null}}const i=(f,u)=>{const d=r.getProp(t,f);try{if(r.typeof(d)!=="string")return null;const w=r.getProp(d,"length"),S=r.getNumber(w);return w.dispose(),S<=u?r.getString(d):se}finally{d.dispose()}},a=i("name",100),s=i("message",300),o=i("stack",4e3),l=o===se?null:o;return a===se||s===se?{message:ii,line:lt(l)}:{message:`${a??"Error"}: ${s??""}`.slice(0,300),line:lt(l)}}catch{return{message:"The bot threw an error.",line:null}}finally{t.dispose()}}broken=!1;call(t,r){const n=this.used;if(this.broken)return{status:"memory",commands:[],logs:[],error:{message:"The bot ran out of memory.",line:null},fuel:0};const i=this.refused();try{const a=this.callInside(t,r,n);return this.refused()===i?a:{status:"memory",commands:[],logs:a.logs,error:{message:"The bot ran out of memory.",line:a.error?.line??null},fuel:a.fuel}}catch{return this.broken=!0,{status:"memory",commands:[],logs:[],error:{message:"The bot ran out of memory.",line:null},fuel:this.used-n}}}callInside(t,r,n){const i=this.vm;this.fresh();const a=i.newNumber(t),s=i.newString(r),o=i.callFunction(this.run,i.undefined,a,s);a.dispose(),s.dispose();const l=this.used-n;if(o.error){if(this.interrupted)return o.error.dispose(),{status:"fuel",commands:[],logs:this.logsOfStoppedCall(),error:null,fuel:l};const f=this.readError(o.error),u=f.message==="InternalError: out of memory";return{status:u?"memory":"error",commands:[],logs:[],error:u?{message:"The bot ran out of memory.",line:f.line}:this.explained(f),fuel:l}}const c=o.value;try{if(i.typeof(c)!=="string")return{status:"error",commands:[],logs:[],error:{message:"The bot sandbox gave no answer.",line:null},fuel:l};const f=i.getProp(c,"length"),u=i.getNumber(f);if(f.dispose(),u>ot)return{status:"error",commands:[],logs:[],error:{message:"The bot gave too many commands in one tick.",line:null},fuel:l};if(this.interrupted)return{status:"fuel",commands:[],logs:this.logsOfStoppedCall(),error:null,fuel:l};const d=i.getString(c);return d==="M"?{status:"memory",commands:[],logs:[],error:{message:"The bot ran out of memory.",line:null},fuel:l}:d==="N"?{status:"error",commands:[],logs:[],error:{message:ye,line:null},fuel:l}:this.parseAnswer(d,l)}finally{c.dispose()}}logsOfStoppedCall(){const t=this.vm;this.limit=this.used+1,this.fresh();const r=this.vm.newNumber(2),n=this.vm.newString(""),i=this.vm.callFunction(this.run,this.vm.undefined,r,n);if(r.dispose(),n.dispose(),i.error)return i.error.dispose(),[];try{if(t.typeof(i.value)!=="string")return[];const a=t.getProp(i.value,"length"),s=t.getNumber(a);if(a.dispose(),s>ot)return[];const o=this.readAnswer(t.getString(i.value));return o?this.keepLogs(o[1],o[2]):[]}finally{i.value.dispose()}}readAnswer(t){let r;try{r=JSON.parse(t)}catch{r=null}return Array.isArray(r)&&Array.isArray(r[0])&&Array.isArray(r[1])?r:null}keepLogs(t,r){const n=[];for(const i of t){if(this.logLines>=this.limits.logLinesPerMatch){this.logCut=!0;break}n.push(String(i).slice(0,this.limits.logLineChars)),this.logLines++}return r===!0&&(this.logCut=!0),n}parseAnswer(t,r){const n=this.readAnswer(t);if(!n)return{status:"error",commands:[],logs:[],error:{message:"The bot sandbox gave an answer it could not read.",line:null},fuel:r};const i=this.keepLogs(n[1],n[2]);if(n[3]==="E"){const[a,s]=n[0],o=typeof a=="string"?a.slice(0,300):"The bot threw an error.",l=typeof s=="number"&&Number.isInteger(s)&&s>0?s:null;return o==="InternalError: out of memory"?{status:"memory",commands:[],logs:i,error:{message:"The bot ran out of memory.",line:l},fuel:r}:{status:"error",commands:[],logs:i,error:this.explained({message:o,line:l}),fuel:r}}return{status:"ok",commands:n[0],logs:i,error:null,fuel:r}}tick(t){return this.limit=this.used+this.limits.fuelPerTick,this.call(1,t)}get logWasCut(){return this.logCut}evalForTest(t){this.limit=this.used+this.limits.fuelPerTick,this.fresh(),this.usesAsync||=at.test(t),this.usesImport||=st(t);const r=this.vm.evalCode(t,q);if(r.error){if(this.interrupted)return r.error.dispose(),{ok:!1,status:"fuel",error:null};const i=this.readError(r.error);return{ok:!1,status:i.message==="InternalError: out of memory"?"memory":"error",error:i}}const n=this.vm.dump(r.value);return r.value.dispose(),{ok:!0,json:JSON.stringify(n)??"undefined"}}dispose(){(this.usesAsync||this.usesImport)&&this.expectFreeAbort();try{this.run?.dispose(),this.run=null,this.vm.dispose(),this.rt.dispose()}catch{}}}function ui(e){switch(e.t){case"idle":return{type:"idle"};case"attack":return{type:"attack",target:e.target};case"mine":return{type:"mine",node:e.node};default:return{type:e.t,x:e.x,y:e.y}}}function ci(e,t){const r=[],n=[],i=[];for(const s of e.entities)s.side===t?x(s.type)?r.push({id:s.id,type:s.type,x:s.x,y:s.y,hp:s.hp,order:ui(s.order),carry:s.carry}):n.push({id:s.id,type:s.type,x:s.x,y:s.y,hp:s.hp,done:$(s),progress:s.built,training:s.training?{type:s.training.type,ticksLeft:s.training.left}:null}):z(e,t,s)&&i.push({id:s.id,type:s.type,x:s.x,y:s.y,hp:s.hp});const a=e.memory[t].map(s=>({id:s.id,x:s.x,y:s.y,amount:s.amount,visible:s.seen===e.tick,seenAt:s.seen}));return{tick:e.tick,side:_[t],ore:e.ore[t],supply:{used:Le(e,t),max:h.maxUnitsPerPlayer},units:r,buildings:n,enemies:i,nodes:a}}function fi(e,t){const r=e.map,n=[];for(let i=0;i<r.height;i++){let a="";for(let s=0;s<r.width;s++)a+=r.walls[i*r.width+s]?"#":".";n.push(a)}return{side:_[t],map:{id:r.id,name:r.name,width:r.width,height:r.height,walls:n},start:{...r.bases[t]},enemyStart:{...r.bases[1-t]},rules:{tickCap:h.tickCap,maxUnitsPerPlayer:h.maxUnitsPerPlayer,units:h.units,buildings:h.buildings}}}async function hi(e,t){const r=[await e(),await e()];return di(r[0],r[1],t)}function di(e,t,r){const n=Mt(r.mapId,r.seed),i=[r.a,r.b],a=[e,t],s=[];try{for(const p of[0,1]){r.callClock?.start(p,"load");const b=Be.load(a[p],i[p].source,{seed:r.seed,side:p,info:fi(n,p),limits:r.limits??Ee});if(r.callClock?.end(p),!b.ok)return{kind:"load-error",side:p,status:b.status,error:b.error};s.push(b.sandbox)}const o=[],l=[],c=[],f=[0,0],u=(r.limits??Ee).fuelPerTick,d=[0,0];for(;!n.result;){const p=n.tick%2===0?[0,1]:[1,0],b=[null,null],m=[null,null];for(const y of p){const W=JSON.stringify(ci(n,y));r.callClock?.start(y,"tick");const A=s[y].tick(W);if(r.callClock?.end(y),r.onCall?.(y,A),r.keepLogs)for(const Gt of A.logs)l.push([n.tick,_[y],Gt]);A.status==="ok"?b[y]=A.commands:A.status==="fuel"?(f[y]++,(f[y]>=h.overBudgetForfeitTicks||A.fuel>u+$t.runOnUnits)&&(m[y]="fuel")):A.status==="memory"?m[y]="memory":(d[y]++,r.keepLogs&&c.length<200&&c.push([n.tick,_[y],(A.error?.message??"Error").slice(0,300),A.error?.line??null]))}const[v,O]=m;if(v&&O?Ft(n,[v,O]):v?Pe(n,0,v):O&&Pe(n,1,O),n.result)break;const G=n.tick,C=Fe(n,b[0],b[1]);if(r.onDrop)for(const y of C.dropped)r.onDrop(G,y.side,y.raw,y.reason);(C.accepted[0].length||C.accepted[1].length)&&o.push([G,C.accepted[0],C.accepted[1]]),r.onTick?.(n.tick)}const S={...n.result,overBudget:f,errors:d,finalStateHash:Bt(n)};return{kind:"replay",replay:{v:1,mapId:r.mapId,seed:r.seed,a:{name:r.a.name,house:r.a.house,sha256:he(r.a.source)},b:{name:r.b.name,house:r.b.house,sha256:he(r.b.source)},rulesSha256:Ht(r.mapId),ticks:o,...r.keepLogs?{logs:l,logCut:[s[0].logWasCut,s[1].logWasCut],errors:c}:{},result:S},final:n}}finally{for(const o of s)o.dispose()}}const ve=100,j=e=>typeof e=="string"?e.slice(0,20):typeof e=="number"||typeof e=="boolean"||e===null?String(e):typeof e;function pi(e){if(!Array.isArray(e)||typeof e[0]!="string")return"a command that is not a list with a name";const[t,,r,n,i]=e;switch(t){case"train":return`train ${j(r)}`;case"move":case"attackMove":return`${t} to ${j(r)}, ${j(n)}`;case"attack":return`attack ${j(r)}`;case"mine":return`mine node ${j(r)}`;case"build":return`build ${j(r)} at ${j(n)}, ${j(i)}`;default:return j(t)}}class mi{kept=[];count=[0,0];add(t,r,n,i){i==="superseded"||i==="unchanged"||this.count[r]++<ve&&this.kept.push([t,r,n,i])}words(t){const r=[this.count[0]>ve,this.count[1]>ve];if(this.kept.length===0)return{list:[],cut:r};const n=Hn(t);return n.ok?{list:this.kept.map(([i,a,s,o])=>({tick:i,side:_[a],command:pi(s),reason:hn(o,s,{state:n.states.at(i),side:a})})),cut:r}:{list:[],cut:r}}}const gi="Your bot";async function yi(e,t,r,n){let i;try{await e(),i=await t()}catch(s){n({type:"failed",message:`The sandbox could not run the match: ${s instanceof Error?s.message:String(s)}`});return}n({type:"ready"}),n(await bi(()=>{const s=i;return i=null,s?Promise.resolve(s):t()},r,n))}async function bi(e,t,r=()=>{}){const n=Nn(t.opponent);if(!n)return{type:"failed",message:"That opponent does not exist."};const i=t.drops?new mi:null;try{const a=await hi(e,{mapId:t.mapId,seed:t.seed,a:{name:gi,source:t.source,house:null},b:{name:n.name,source:n.source,house:n.key},keepLogs:!0,onTick:s=>{s%100===0&&r({type:"progress",tick:s})},...i?{onDrop:(s,o,l,c)=>i.add(s,o,l,c)}:{}});return a.kind==="load-error"?{type:"load-error",side:a.side===0?"a":"b",status:a.status,error:a.error}:i?{type:"replay",replay:a.replay,drops:i.words(a.replay)}:{type:"replay",replay:a.replay}}catch(a){return{type:"failed",message:`The sandbox could not run the match: ${a instanceof Error?a.message:String(a)}`}}}const ut=self,vi=Br();ut.onmessage=e=>{e.data?.type==="run"&&yi(Fr,vi,e.data,t=>ut.postMessage(t))};var wi=Object.freeze({__proto__:null,QuickJSModuleCallbacks:xt,QuickJSWASMModule:dr,applyBaseRuntimeOptions:St,applyModuleEvalRuntimeOptions:Ot});
//# sourceMappingURL=match.worker-BRrBwowX.js.map
