// 对比同一批已经确定的乘区。只读连续的 double，每行按原顺序写出一个伤害值。
#include <algorithm>
#include <cstddef>
#include <node_api.h>
static inline double direct(const double* x) {
  const double def = (x[4]+20)/ (x[4]+20+(x[5]+20)*std::max(0.0,1-x[6]/100));
  return x[0]*(1+x[1]/100)*std::max(0.0,1-x[2]/100)*(1+x[3]/100)*def*
    (1-x[7]/100)*(1+x[8]/100)*(x[9] ? 1 : .9);
}
static bool data(napi_env env, napi_value arg, double** out, size_t* n) {
  napi_typedarray_type type;
  void* region=nullptr;
  if(napi_get_typedarray_info(env,arg,&type,n,&region,nullptr,nullptr)!=napi_ok ||
      !region || type!=napi_float64_array) return false;
  *out=static_cast<double*>(region);
  return true;
}
static napi_value invoke(napi_env env,napi_callback_info info) {
  size_t count=4,n=0,m=0;
  napi_value args[4];
  double *x=nullptr,*out=nullptr;
  uint32_t from=0,length=0;
  if(napi_get_cb_info(env,info,&count,args,nullptr,nullptr)!=napi_ok||count!=4||
     !data(env,args[0],&x,&n)||!data(env,args[1],&out,&m)||
     napi_get_value_uint32(env,args[2],&from)!=napi_ok||
     napi_get_value_uint32(env,args[3],&length)!=napi_ok||
     from>m||length>m-from||m>n/10) {
    napi_throw_range_error(env,nullptr,"输入数组或区间无效");
    return nullptr;
  }
  for(size_t i=from;i<size_t(from)+length;i++)out[i]=direct(x+10*i);
  return nullptr;
}
static napi_value init(napi_env env,napi_value exports) {
  napi_value fn;
  napi_create_function(env,"hits",NAPI_AUTO_LENGTH,invoke,nullptr,&fn);
  return fn;
}
NAPI_MODULE(direct,init)
