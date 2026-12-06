CXX ?= c++
CPPFLAGS += -DBOOST_ERROR_CODE_HEADER_ONLY $(shell pkg-config --cflags libcurl libxml-2.0)
CXXFLAGS ?= -O2
CXXFLAGS += -std=c++20 -pthread -MMD -MP
LDLIBS ?= -lsqlite3 -larchive -lcurl -lxml2 -pthread
SRC := $(wildcard native/*.cpp)
OBJ := $(SRC:native/%.cpp=build/native/%.o)

.PHONY: all test native-test clean
all: build/wa

build/wa: $(OBJ)
	$(CXX) $(LDFLAGS) -o $@ $^ $(LDLIBS)

build/native/%.o: native/%.cpp
	@mkdir -p $(@D)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) -c $< -o $@

native-test test: build/wa
	python3 native/tests.py

clean:
	rm -rf build/native build/wa

-include $(OBJ:.o=.d)
